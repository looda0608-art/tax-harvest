# 2026 Tax-Loss Harvesting & Wash-Sale Calculator

Net your 2026 gains, harvest a loss and see the actual tax bill before and after — including what the $3,000 ordinary-income limit really does, the 0%/15%/20% capital-gain bands, the 3.8% NIIT, and the first date you can safely buy the position back without triggering the 30-day wash-sale rule.

**Live tool:** https://loodatools.com/tax-harvest/

## What it answers

- **Where the harvested loss goes** — short-term against short-term, long-term against long-term, then across characters, then against ordinary income: applied in the order the statute requires, so the saving is the real one and not the headline loss × your rate.
- **The $3,000 limit** — the ordinary-income deduction cap ($1,500 for married filing separately) and the carryforward that survives to the next year.
- **Where the saving stops** — a loss against a long-term gain inside the 0% band saves nothing; a loss against a short-term gain saves at the ordinary rate; the 3.8% NIIT surtax applies on top when MAGI is over the threshold.
- **The 30-day wash-sale clock** — the safe rebuy date from your sale date, whether a purchase in the last 30 days already poisoned the loss (including a dividend reinvestment or a purchase in an IRA), and how a substantially identical replacement fund keeps the exposure without the wash sale.
- **Year-end run-out** — what is left to harvest after the gains already booked, and whether harvesting more is worth anything this year at all.
- Four worked harvests (short-term gain, long-term gain above the surtax line, no gains, gains already in the 0% band), a shareable link with the inputs in the URL, copy summary.

## Files

```
index.html      page, SEO meta, FAQ JSON-LD, GA4
engine.js       pure calculation engine (browser + QuickJS)
app.js          UI, share link, copy summary
style.css       styles
tests/          engine tests (hand-computed from the statute), browser runner
404.html robots.txt sitemap.xml og.png
```

## What the page covers as law (tax year 2026)

| Item | Source |
|---|---|
| Short-term vs long-term netting, $3,000 limit, carryforward | IRC §1211(b), §1212(b) |
| 0% / 15% / 20% long-term capital gain and qualified dividend bands | Rev. Proc. 2025-32 §4.03 |
| Ordinary brackets and standard deduction | Rev. Proc. 2025-32 §4.01, §4.14 |
| Wash sale, 30 days before and after, substantially identical securities | IRC §1091 |
| Net investment income tax 3.8% | IRC §1411 |

Not modeled: state tax, option and crypto-specific wash-sale treatment, and the allocation of a carryforward between short- and long-term. The page says so.

## Privacy & usage

No sign-up, no account. Trade amounts and gains stay in the browser — nothing is uploaded or stored on a server. Estimates for education only — not tax or investment advice; harvesting decisions belong with your own adviser and your own plan.

Part of [LoodaTools](https://loodatools.com/) — free, browser-local calculators and file tools. [English hub](https://loodatools.com/en/) · [한국어 허브](https://loodatools.com/) · [About](https://loodatools.com/about.html) · [Privacy](https://loodatools.com/privacy.html)

## Related calculators

| Calculator | Live | What it pairs with |
|---|---|---|
| CliffMap — every 2026 federal tax cliff | https://loodatools.com/cliffmap/ | where the realized gain lands among the brackets and surtaxes |
| Roth conversion + IRMAA optimizer | https://loodatools.com/roth-irmaa-optimizer/ | use up the room a harvested loss creates |
| RSU / NSO / ESPP withholding gap | https://loodatools.com/rsu-withholding-gap/ | the withholding side of the same equity income |
| CA & CO state AMT | https://loodatools.com/ca-co-amt-calc/ | state treatment for ISO and SALT-heavy filers |
| PlanCliff — health plan cost curve | https://loodatools.com/plancliff/ | keep MAGI low enough for the premium tax credit |

## Keywords

**English:** tax-loss harvesting calculator 2026, wash-sale rule 30 days, wash sale safe date calculator, $3,000 capital loss limit, capital gains netting calculator, 0% capital gains bracket, net investment income tax 3.8%, harvest losses against gains, substantially identical fund replacement, year-end tax planning, no sign-up tax calculator

**한국어:** 미국 세금 손실 수확 계산기, 워시세일 30일 규칙, 양도손실 3,000달러 한도, 자본이득 상계 계산, 3.8% 니트, 연말 절세 계산기, 무가입 계산기
