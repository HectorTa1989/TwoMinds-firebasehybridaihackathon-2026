# Sample documents

`public/samples/` holds three **synthetic** documents. They are served at `/samples/` and the app offers them as one-click samples. Every name, address, number, code and date on them is invented. Each page carries a red "SYNTHETIC SAMPLE · FICTIONAL" tag, a faint diagonal watermark, and a footer line saying it was made for the demo.

They are built with ambiguity that a person (or a model) can reasonably read two ways. Nothing in the app, the tests or these notes says what a model will output for them, and nothing is hard-coded.

| File | What it is | Deliberately hard to read |
| --- | --- | --- |
| `medical-bill.png` | A hospital statement with four charges and a payment box. | A smudged digit in the patient responsibility and in the amount due (a thumb has dragged across them). The same lab panel is listed twice. The date of service, `03/04/2026`, can be read as March 4 or April 3. The amount enclosed is left blank. |
| `lease.png` | A one-page residential lease with ten clauses. | The monthly rent is crossed out by pen and rewritten by hand with initials, while the security deposit still equals the crossed-out figure. The term start, `02/03/2027`, can be read two ways. Clauses on late fees, automatic renewal, early termination and pet fees are real things to double-check. |
| `insurance-denial.png` | A notice of claim decision. | A coffee ring and a smudge cover parts of two "you may owe" figures and the total. The same MRI line appears twice. The appeal window is stated as 180 days from the letter date. |

## Regenerating

The PNGs are committed. You only need to regenerate if you change a template in `scripts/samples/`:

```bash
npm i --no-save playwright && npx playwright install chromium
npm run samples
```

The script renders each HTML template with Chromium at 800×1040 CSS pixels (1.35× scale), embeds the fonts (Source Serif 4 and Caveat for the handwriting), and writes the PNGs. Playwright is not a project dependency.

## Using them for your own demo

Please keep the watermark and the footer. They are there so nobody mistakes these pages for real documents.
