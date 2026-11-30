#!/usr/bin/env python3
"""Pull NGX corporate disclosures into this repo.

Source: the list behind https://ngxgroup.com/exchange/data/corporate-disclosures/
(the page reads it from NGX's public SharePoint document library, "XFinancial_News").

Writes:
  data/disclosures.json      newest-first list the website reads
  pdfs/<file>.pdf            copies of the most recent filings, so the site can open
                             them without CORS proxies (older copies are pruned).
                             pdfs/ is NOT committed (it would bloat git history); the
                             workflow caches it and publishes it with the GitHub Pages site.

Standard library only, so the GitHub Action needs no installs.
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_FILE = os.path.join(ROOT, "data", "disclosures.json")
PDF_DIR = os.path.join(ROOT, "pdfs")

PAGE_URL = "https://ngxgroup.com/exchange/data/corporate-disclosures/"
LIST_API = (
    "https://doclib.ngxgroup.com/_api/Web/Lists/GetByTitle('XFinancial_News')/items/"
    "?$select=URL,Modified,Created,CompanyName,CompanySymbol,InternationSecIN,Type_of_Submission"
    "&$orderby=Created%20desc&$top={top}"
)
LIST_SIZE = int(os.environ.get("NGX_LIST_SIZE", "500"))   # rows kept in the JSON
PDF_KEEP = int(os.environ.get("NGX_PDF_KEEP", "60"))      # newest PDFs copied into the repo
PDF_MAX_BYTES = 15 * 1024 * 1024                          # skip unusually large files

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; NGXFlash/1.0; +https://github.com/PlugPortal/NGXFlash)",
    "Accept": "application/json;odata=nometadata",
    "Referer": PAGE_URL,
}


def http_get(url, accept=None, retries=3, meta=None):
    h = dict(HEADERS)
    if accept:
        h["Accept"] = accept
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers=h)
            with urllib.request.urlopen(req, timeout=60) as r:
                if meta is not None:
                    meta["status"], meta["type"] = r.status, r.headers.get("Content-Type", "")
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (i + 1))
    raise last


def classify(title):
    t = (title or "").upper()
    if "RIGHTS" in t or "DIVIDEND" in t:
        return "rights"
    if "BUYBACK" in t or "BUY BACK" in t or "OWN SHARES" in t:
        return "buyback"
    if "SUSPENSION" in t:
        return "suspension"
    if "BOARD MEETING" in t:
        return "board"
    if "DEALING" in t or "INSIDER" in t:
        return "insider"
    return "governance"


def pretty_date(iso):
    """'2026-11-27T13:05:00Z' -> 'November 27th 2026' (same style as the NGX page)."""
    try:
        d = datetime.strptime(iso[:10], "%Y-%m-%d")
    except Exception:  # noqa: BLE001
        return iso or ""
    n = d.day
    suf = "th" if 11 <= n % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{d.strftime('%B')} {n}{suf} {d.year}"


def tidy(t):
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"DIRECTORSDEALINGS?", "DIRECTORS DEALINGS", t, flags=re.I)
    t = re.sub(r"\b(PLC|LIMITED|LTD)\s*-\s*", r"\1 - ", t)
    t = re.sub(r"\b(PLC|LIMITED|LTD) (?!- )(?=[A-Z])", r"\1 - ", t)
    # "FCMB GROUP PLC - FCMB GROUP PLC - X" / "CUTIX PLC.-CUTIX PLC - X" -> "FCMB GROUP PLC - X"
    t = re.sub(r"^(.{3,80}?)\.?\s*-\s*\1\.?(?:\s*-\s*|\s+|$)", r"\1 - ", t, flags=re.I).rstrip(" -")
    return t


def title_from(url, desc, company):
    """Use the link text if SharePoint gives it, else rebuild a title from the file name."""
    if desc and desc.strip() and desc.strip() != url and not desc.lower().startswith("http"):
        return tidy(desc)
    name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
    name = re.sub(r"\.pdf$", "", name, flags=re.I)
    name = re.sub(r"^\d+_", "", name)
    name = re.sub(r"_?CORPORATE_ACTIONS?_[A-Z]+_\d{4}$", "", name, flags=re.I)
    name = re.sub(r"[_]+", " ", name).strip()
    name = re.sub(r"^(.+?)\s*-\s*\1\b", r"\1", name, flags=re.I)  # "OANDO PLC-OANDO PLC - X" -> "OANDO PLC - X"
    return tidy(name.upper() or (company or "DISCLOSURE"))


def safe_name(url):
    name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name)
    if not name.lower().endswith(".pdf"):
        name += ".pdf"
    return name[:150]


def normalise(raw):
    items = raw.get("value")
    if items is None:
        items = (raw.get("d") or {}).get("results", [])
    out = []
    for it in items:
        link = it.get("URL")
        if isinstance(link, dict):
            url, desc = link.get("Url", ""), link.get("Description", "")
        else:
            url, desc = str(link or ""), ""
        if not url:
            continue
        url = url.replace(" ", "%20")
        company = (it.get("CompanyName") or "").strip()
        title = title_from(url, desc, company)
        created = it.get("Created") or it.get("Modified") or ""
        out.append({
            "company": company,
            "ticker": (it.get("CompanySymbol") or "").strip().upper(),
            "isin": (it.get("InternationSecIN") or "").strip().upper(),
            "type": (it.get("Type_of_Submission") or "").strip(),
            "title": title,
            "cat": classify(" ".join([title, it.get("Type_of_Submission") or "", url])),
            "created": created,
            "date": pretty_date(created),
            "url": url,
            "local": "",
        })
    return out


def fetch_list():
    """SharePoint answers in different JSON flavours depending on the Accept header; try each."""
    url = LIST_API.format(top=LIST_SIZE)
    for accept in ("application/json;odata=verbose", "application/json;odata=nometadata", "application/json"):
        meta = {}
        try:
            body = http_get(url, accept=accept, meta=meta)
        except Exception as e:  # noqa: BLE001
            print(f"[{accept}] request failed: {e}", file=sys.stderr)
            continue
        text = body.decode("utf-8", "replace").lstrip("\ufeff").strip()
        try:
            return json.loads(text)
        except ValueError:
            print(f"[{accept}] HTTP {meta.get('status')} {meta.get('type')} - not JSON, "
                  f"{len(body)} bytes, starts: {text[:200]!r}", file=sys.stderr)
    raise SystemExit("Could not read the NGX disclosures list (see messages above).")


def main():
    raw = fetch_list()
    items = normalise(raw)
    if not items:
        print("No disclosures returned; leaving existing data untouched.", file=sys.stderr)
        sys.exit(1)

    os.makedirs(PDF_DIR, exist_ok=True)
    keep = set()
    downloaded = 0
    for it in items:
        if len(keep) >= PDF_KEEP:
            break
        if not it["url"].lower().split("?")[0].endswith(".pdf"):
            continue
        fname = safe_name(it["url"])
        path = os.path.join(PDF_DIR, fname)
        if not os.path.exists(path):
            try:
                blob = http_get(it["url"], accept="application/pdf,*/*")
            except Exception as e:  # noqa: BLE001
                print(f"skip {fname}: {e}", file=sys.stderr)
                continue
            if not blob.startswith(b"%PDF") or len(blob) > PDF_MAX_BYTES:
                print(f"skip {fname}: not a PDF or too large", file=sys.stderr)
                continue
            with open(path, "wb") as f:
                f.write(blob)
            downloaded += 1
        keep.add(fname)
        it["local"] = "pdfs/" + fname

    # Prune copies that dropped out of the newest set, so the repo stays small.
    for f in os.listdir(PDF_DIR):
        if f.lower().endswith(".pdf") and f not in keep:
            os.remove(os.path.join(PDF_DIR, f))

    os.makedirs(os.path.dirname(DATA_FILE), exist_ok=True)
    try:
        with open(DATA_FILE, encoding="utf-8") as f:
            if json.load(f).get("items") == items:
                print(f"No change ({len(items)} disclosures).")
                return
    except Exception:  # noqa: BLE001
        pass
    payload = {
        "source": PAGE_URL,
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(items),
        "items": items,
    }
    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    print(f"{len(items)} disclosures, {len(keep)} PDFs kept, {downloaded} new.")


if __name__ == "__main__":
    main()
