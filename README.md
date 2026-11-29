# #NGXFlash ⚡

Free, browser-only tool that turns **NGX corporate disclosures** into fact-only flash posts for X, and saves the filing as compressed **JPEG/PNG** images.

No signup, no server, no API keys. Everything runs in the visitor's browser.

Data source: [NGX Corporate Disclosures](https://ngxgroup.com/exchange/data/corporate-disclosures/) (PDFs on doclib.ngxgroup.com).

## What it does

| Feature | How it works |
|---|---|
| Disclosure feed | Newest 500 NGX filings, pulled from the NGX corporate disclosures page by a GitHub Action (see below). A saved snapshot is the fallback. |
| Load a PDF | Click a filing, paste a doclib.ngxgroup.com link, or drag and drop a downloaded PDF. NGX blocks direct browser downloads (CORS), so the app tries free proxies. **Upload always works.** |
| #NGXFlash post | Reads the PDF text and states what the document says: no opinion, no "take". Three versions: **Full NGXFlash**, **Compact (≤280)** and **Headline**. |
| JPEG/PNG export | Renders each page at 1.0×–2.5×, exports JPEG (quality 0.30–0.95) or PNG, shows the size saved, and downloads single pages or a ZIP. |

## Where the data comes from

Documents are pulled from **[ngxgroup.com/exchange/data/corporate-disclosures](https://ngxgroup.com/exchange/data/corporate-disclosures/)**. That page loads its table from NGX's public document library on doclib.ngxgroup.com, which also gives each company's symbol and ISIN.

NGX doesn't let other websites read that list or the PDFs from a visitor's browser. So a GitHub Action, `.github/workflows/fetch-disclosures.yml`, does the pulling instead:

- It runs every **30 minutes, Monday to Friday, 07:00–20:30 Lagos time**. You can also run it any time from **Actions → Fetch NGX disclosures → Run workflow**.
- It runs `scripts/fetch_disclosures.py`, which saves:
  - `data/disclosures.json`: the newest 500 filings (company, symbol, ISIN, title, date, NGX link)
  - `pdfs/`: copies of the newest 60 PDFs, so they open on the site straight away. Older copies are deleted automatically to keep the repo small.
- It commits only when something has changed.

The site reads `data/disclosures.json` when it opens. Filings with a saved copy open from the repo. Older ones are fetched from NGX through free proxies, and you can upload the PDF if that fails. The ISIN comes from the PDF if it is printed there, otherwise from NGX's list.

You can change the counts with the `NGX_LIST_SIZE` and `NGX_PDF_KEEP` environment variables in the workflow.

## Post format (Directors' dealings)

```
#DirectorsDealing
BUY

Abbey Bank Plc $ABBEYBANK |
25 Nov 2026 |
NGX |
ISIN: NGABBEY00001 |

Substantial Shareholder buys 3778018 units at ₦6.71 per share

Purchased: 3778018 ordinary shares
Price: ₦6.71 per share
Total Value: ₦25,350,500.78
#DirectorsDealing #NGX #AbbeyBank #MarketDisclosure #NigeriaEquities
```

- **BUY / SELL**: read from the "Nature of transaction" line, or from purchase/sale wording.
- **Who**: Substantial Shareholder, Director, Person Closely Associated or Insider.
- **Quantity / Price**: from the volume and price fields. The quantity is shown without commas.
- **Total Value**: taken from the PDF if it is stated there. Otherwise it is calculated as quantity × price, and the app tells you it did that.
- **ISIN**: shown only if one is found in the PDF.
- Any figure that can't be found is **left out, never guessed**. The app warns you so you can add it.

Other filings (rights issue, buyback, suspension, board meeting, other disclosures) use the same header block with their own hashtag (`#RightsIssue`, `#ShareBuyback`, `#TradingSuspension`, `#BoardMeeting`, `#CorporateDisclosure`), the filing title, and the key sentence from the document.

The **Full** post can run past 280 characters. That needs X Premium (long posts), the same as the sample. **Compact** fits a free X account.

## Deploy free

The whole site is one `index.html` file.

- **GitHub Pages:** go to repo **Settings → Pages → Deploy from branch → `main` / (root)**. The site goes live at `https://plugportal.github.io/NGXFlash/` (or similar).
- **Netlify Drop:** drag `index.html` onto app.netlify.com/drop.
- **Vercel / Cloudflare Pages:** import the repo, with no build command and the root as output.

## Limitations

- Live PDF fetching depends on free proxies. If they're busy, download the PDF from NGX and drop it in.
- Extraction is rule-based, not AI. NGX filings vary in layout, so **always check the figures against the PDF before posting**.
- Scanned (image-only) PDFs have no text to read. Conversion still works, and the post falls back to the filing title.
- Posting uses X's share link (no API key). Automatic posting would need an X developer account.

Independent tool, not affiliated with Nigerian Exchange Group. Not investment advice.
