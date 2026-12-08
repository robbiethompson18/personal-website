---
title: stonks-during-agi
date: 2026-12-07
draft: true
---

Lots of EAs who are very AI-pilled suggested lots of trades you can do with this secret knowledge.
Some I buy, some I do not.

- [AGI and the EMH: markets are not expecting aligned or unaligned AI in the next 30 years](https://www.lesswrong.com/posts/ngpC5PFAgxHJMhicM/agi-and-the-emh-markets-are-not-expecting-aligned-or)
  (Trevor Chow, Basil Halperin & J. Zachary Mazlish, 2023)
- [On AI and Interest Rates](https://thezvi.substack.com/p/on-ai-and-interest-rates) (Zvi
  Mowshowitz, 2023)
- [Investing for a World Transformed by AI](https://www.lesswrong.com/posts/jvHLBEXXEtZtt4KFP/investing-for-a-world-transformed-by-ai)
  (Peter McCluskey, 2023)
- [How to (hopefully ethically) make money off of AGI](https://www.lesswrong.com/posts/CTBta9i8sav7tjC2r/how-to-hopefully-ethically-make-money-off-of-agi)
  (habryka, Zvi, Cosmos & NoahK, 2023)
- [My simple AGI investment & insurance strategy](https://www.lesswrong.com/posts/vvg6DmJSprDLNhW3v/my-simple-agi-investment-and-insurance-strategy)
  (Dean Valentine, 2024)
- [Tail SP 500 Call Options](https://www.lesswrong.com/posts/JotRZdWyAGnhjRAHt/tail-sp-500-call-options)
  (sapphire, 2025)

<!-- @robbie done (was "@c plz link some of these! …"): added the six links above, each opened and checked. Trades, in order: Chow et al. short long-dated Treasuries (or borrow now); Zvi's reply to them says there's no strong winning rates trade and prefers a fixed-rate mortgage and AI-exposed equities; McCluskey buys semiconductor equipment makers, Google, solar and grid; the dialogue lands on index funds tilted to MSFT/GOOG/NVDA/TSM plus T-bills over long bonds, with NoahK short long-dated bonds; Valentine buys far out-of-the-money LEAPS calls on VTI; sapphire buys 2028-2030 SPX calls at 10K-12K strikes. Not listed, but relevant to the Indices section: the Chow et al. trio's "Against using stock prices to forecast AI timelines" (2023), https://www.lesswrong.com/posts/yFkNYyspBBqfSeBx9/against-using-stock-prices-to-forecast-ai-timelines -->

I am going to ignore "money doesn't exist in the future" considerations for now.

## The Good: Rates

The argument is simple and the educated reader can skip to the next section.

Interest rates reflect time inflation + the expected growth of capital.

On average from 1970 to 2020, the overnight discount rate was [5.1%](@fedfunds), real economic
growth was [2.7%](@realgdp), and inflation was [3.9%](@cpi). I am glossing the difference between
GDP growth and the growth of invested capital.[^gloss]

[^gloss]:
    GDP is goods produced each year, whereas your investment grows alongside capital stock, which
    are different. The discount rate is guaranteed growth, so we expect it to lower than the average
    growth of capital; you pay to reduce risk.

<!-- @robbie done (was "x%, y%, z%"): US figures, simple averages over 1970-2020. Effective federal funds rate 5.06% (I read "overnight discount rate" as fed funds; the Fed's discount-window rate is a different series), real GDP growth 2.69% a year (BEA), CPI inflation 3.94% a year. -->

{@fedfunds}: Board of Governors of the Federal Reserve System, "Federal Funds Effective Rate,"
monthly, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/FEDFUNDS>

{@realgdp}: U.S. Bureau of Economic Analysis, "Real Gross Domestic Product," percent change from
preceding year, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/A191RL1A225NBEA>

{@cpi}: World Bank, "Inflation, consumer prices for the United States," annual, averaged over 1970
to 2020. <https://fred.stlouisfed.org/series/FPCPITOTLZGUSA>

In the singularity, we expect the capital stock to grow astronomically quickly. One robot factory
today could become 100 robot factories in a month. Ignore the trade of 'buy the robot factory' for
now: just sell government bonds! Some schmuck with a Fidelity account wants to buy ten-year
treasuries with a 5% yield. You can sell them to him, take his $1mm, and buy a robot factory. In ten
years your robot factory will have become $10^{240}$ robot factories, e.g. $10^{246}$ dollars
(assuming no inflation), of which you return a measly $1mm to said schmuck.

<!-- @robbie done (was "@c please fill in for me"): 100x a month for 120 months is 100^120 = 10^240 factories; at $1mm each that's 10^246 dollars. Written as KaTeX; checked that the bare $1mm in this paragraph still renders as text. The schmuck is also owed his 5%: about $1.63mm back with annual compounding. -->

For inflation to get you here, it has to be massively negative, eg your one robot factory is worth
far less than $1mm. Appealing to "the Fed mandates 2% inflation annually" during the singularity is
lame. But there are lots of reasons to not have deflation. (@c what are they? )

<!-- @robbie (re "@c what are they?"): from memory, not researched. (1) Deflation needs a money supply that doesn't keep up with output (MV = PQ: Q explodes, so P only falls if M stays put). The Fed can print without limit, so deflation only happens if it chooses to allow it. (2) Banks create money when they lend, and a capital boom is a lending boom, so M grows on its own. (3) The US government is the largest nominal debtor there is, and households and firms owe fixed-dollar debts too; deflation makes all of it heavier in real terms (Fisher's debt deflation), so every political incentive points toward inflating. (4) Nominal wages and prices are sticky downward, so deflation shows up as layoffs and defaults before it shows up as lower prices; that's the lesson central banks took from the 1930s and from Japan. (5) Under deflation cash earns a positive real return for doing nothing, which pulls money out of investment, and the Fed can't cut rates much below zero to offset it. The steelman for deflation: late-1800s America under the gold standard had falling prices alongside fast growth, because money was tied to gold. To kill your trade, prices would have to fall about as fast as the factories multiply. -->

## The Ugly: Indices

This section is complicated; the educated reader should explain why I'm wrong in the comments.

- Leopold thinks most equities to 0
- Labs could get nationalized (still a good trade)
- Labs could be utility-like
