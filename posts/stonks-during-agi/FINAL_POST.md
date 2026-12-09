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

I am going to ignore "money doesn't exist in the future" considerations for now.

## Rates

The argument is simple and the educated reader can skip to the next section.

Interest rates reflect time inflation + the expected growth of capital.

On average from 1970 to 2020, the overnight discount rate was [5.1%](@fedfunds), real economic
growth was [2.7%](@realgdp), and inflation was [3.9%](@cpi). I am glossing the difference between
GDP growth and the growth of invested capital.[^gloss]

[^gloss]:
    GDP is goods produced each year, whereas your investment grows alongside capital stock, which
    are different. The discount rate is guaranteed growth, so we expect it to be lower than the
    average growth of capital; you pay to reduce risk.

In the singularity, we expect the capital stock to grow astronomically quickly. One robot factory
today could become 100 robot factories in a month. Ignore the trade of 'buy the robot factory' for
now: just sell government bonds! Some schmuck with a Fidelity account wants to buy ten-year
treasuries with a 5% yield. You can sell them to him, take his \$1mm, and buy a robot factory. In
ten years your robot factory will have become $10^{240}$ robot factories, e.g. $10^{246}$ dollars
(assuming no inflation), of which you return a measly \$1.6mm to said schmuck.

For inflation to get you here, it has to be massively negative, eg your one robot factory is worth
far less than \$1mm. Appealing to "the Fed mandates 2% inflation annually" during the singularity is
lame. But there are lots of reasons to not have deflation, first among them that deflation increases
the real value of government debt. Why would USG choose to owe more 'value' when it could owe
less?[^sticky]

[^sticky]: Also wages are sticky so people get laid off, prices are sticky so costs go up, etc.

I think this is a sick trade. I bought some way-out-of-the-money TLT puts that imply 10% interest
rates, and I should probably buy some ones that are less far out of the money.

@c what would it take to just short TLT on my IBKR account? What 'margin' do I pay? go research plz.

@robbie (re "what would it take to just short TLT"): Mechanically easy. You need a margin account
(US rule: at least \$2,000 equity) and then you just sell TLT; it's general collateral, so the
borrow is always there (about 10M shares available on IBKR's feed). Margin: Reg T makes you hold 50%
of the short's value as equity at the end of the day on top of the sale proceeds (the "150%"), and
IBKR's maintenance floor is 30% of the short's current value. So a \$100k short needs \$50k of your
own equity to open, and you get auto-liquidated if your equity falls below 30% of what the short is
now worth. The cost that matters is carry, not margin: (1) you pay TLT's distributions, about 4.8% a
year trailing (30-day SEC yield 5.26% on Nov 23); (2) a borrow fee, 0.3% a year in IBKR's October
data; (3) IBKR pays you interest on the short proceeds, but 0% on the first \$100k and 2.64%
(benchmark minus 1.25%, IBKR Pro; 1.64% on Lite) from \$100k to \$1mm. Net: a \$100k short bleeds
about 5.1% a year, a \$500k short about 3%. Your posted equity earns IBKR's normal cash rate either
way. Payoff: TLT's duration is about 14.7 years, so long yields going from ~5.2% to 10% drops it
about 45% (with convexity), and the gain is capped at 100%. The cheaper version of the same bet is
shorting 30-year Treasury futures (ZB, or UB for more duration) in the same IBKR account: carry is
roughly coupon minus repo (SOFR is ~4.0%), so about 1% a year instead of 5%, and margin is around
\$4-6k per \$100k-face contract. Sources: IBKR short sale cost page
(interactivebrokers.com/en/pricing/short-sale-cost.php), IBKR shorting FAQ, iShares TLT page,
CurvedTrading's TLT borrow history.

@c Wait sorry Claude this makes no sense why should I pay 5% for TLT and 1% for ZB? Surely that
means ZB should drift up in a way that TLT shouldn't? I guess I'm fine with paying dividends because
that will be reflected in stock price. I'm sad to lose borrow fees, but it's GC that's like a copule
bps right? And I have margin. So the main concern is ... idk what? Anyway both seem fine to short.
You tell me.

@robbie (re "Wait sorry Claude this makes no sense"): You're right, I framed it badly. The dividends
aren't the cost: TLT's price drops by each distribution on the ex-date, so paying them is a wash.
The cost of either short, if yields don't move, is the bond's yield (about 5.2%, what a long holder
earns) minus what you earn on the cash the short frees up. A futures price has full repo financing
built in (ZB trades below spot and drifts up toward it at about yield minus repo, roughly 1% a
year), so the futures short in effect earns SOFR on the notional. The TLT short earns whatever IBKR
pays on the proceeds: 0% on the first \$100k, 2.64% from \$100k to \$1mm. That's the whole 5%-vs-1%
gap: IBKR keeps the interest on your short proceeds. Borrow is 0.3% a year, so 30 bps, not a couple;
IBKR's floor for easy-to-borrow ETFs is around there. Your margin isn't a cost, it's your cash
sitting in the account earning IBKR's normal rate. So the main concerns are (1) that haircut on
proceeds interest, which favors futures at any size under a few \$mm, and (2) a rally: at 50% posted
equity and 30% maintenance, TLT up 15% (long yields down about 1 point) triggers liquidation, so
post more than the minimum. Futures also need rolling every quarter. For a smaller bet than one
\$100k-face ZB, CME's Micro 30-Year Yield futures are about \$10 per basis point. Both are fine to
short; futures are cheaper.

## The Ugly: Stocks

If the singularity is nigh, there are some straightforward trades you can make:

- Buy stocks of AI companies (eg Anthropic).
- But stocks of chip companies (eg Nvidia).
- Buy stocks of whatever supplies the chip companies (eg ASML).

These trades are crowded (thanks, Leopold), but if you're as pilled as the average Constellation
member, they're probably still good. I don't have much money in them.

The rest of this section is complicated; the educated reader should explain why I'm wrong in the
comments.

It's not clear to me that stock _indices_ go up astronomically during the singularity.

Let's imagine that tomorrow someone discovers Earth Prime, which you can teleport to effortlessly,
with all the same natural resources as earth. Should the market go up? On the one hand, every
company that, e.g., drills oil is going to be able to drill a lot more oil. But why should the
market reward me for having stocks and not _cash_ before this news broke? My cash will also become
super valuable! So many new businesses!

One way to model this is that expected cash flows went way up for the average company, but also
interest rates went way up. So the market doesn't spike. 

By the same analysis, the market may never spike during the singularity.

By the same analysis, it may not crash if we pass a pacing bill!

{@fedfunds}: Board of Governors of the Federal Reserve System, "Federal Funds Effective Rate,"
monthly, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/FEDFUNDS>

{@realgdp}: U.S. Bureau of Economic Analysis, "Real Gross Domestic Product," percent change from
preceding year, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/A191RL1A225NBEA>

{@cpi}: World Bank, "Inflation, consumer prices for the United States," annual, averaged over 1970
to 2020. <https://fred.stlouisfed.org/series/FPCPITOTLZGUSA>
