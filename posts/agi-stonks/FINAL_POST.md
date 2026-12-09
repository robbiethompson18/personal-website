---
title: AGI, Stonks
date: 2026-12-08
draft: false
---

TLDR: during the singularity I expect interest rates to skyrocket; I'm not sure what will happen to
equities.

## Rates

The argument is simple and the educated reader can skip to the next section.

Interest rates reflect the sum of inflation and the expected growth of capital.

On average from 1970 to 2020, the overnight fedfunds rate was [5.1%](@fedfunds), real economic
growth was [2.7%](@realgdp), and inflation was [3.9%](@cpi). I am glossing the difference between
GDP growth and the growth of invested capital.[^gloss] Rates are a little below the sum of growth
and inflation, as expected.

[^gloss]:
    GDP is goods produced each year, whereas your investment grows alongside capital stock. These
    are subtly different. The discount rate is guaranteed growth, so we expect it to be lower than
    the average growth of capital (and stock growth to be slightly higher).

In the singularity, we expect the capital stock to grow astronomically quickly. One robot factory
today could become 100 robot factories in a month. Ignore the trade of 'buy the robot factory' for
now: just sell government bonds! Some schmuck with a Fidelity account wants to buy ten-year
treasuries with a 5% yield. You can sell them to him, take his \$1mm, and buy a robot factory. In
ten years your robot factory will have become $10^{240}$ robot factories, i.e. $10^{246}$ dollars
(assuming no inflation), of which you return a measly \$1.6mm to said schmuck.

For inflation to make this trade unattractive, it has to be massively negative. That is, a robot
factory must be worth far less than \$1mm in ten years. Appealing to "the Fed mandates 2% inflation
annually" during the singularity is lame. But there are lots of reasons to not have deflation, first
among them that deflation increases the real value of government debt. Why would USG choose to owe
more 'value' when it could owe less?[^sticky]

[^sticky]: Also wages are sticky so people get laid off, prices are sticky so costs go up, etc.

I believe in this trade. I bought some way-out-of-the-money TLT puts that imply 10% interest rates,
and plan to short some rates futures.

## Stonks

If the singularity is nigh, there are some straightforward trades you can make:

- Buy stocks of AI companies (eg Anthropic).
- Buy stocks of chip companies (eg Nvidia).
- Buy stocks of whatever supplies the chip companies (eg ASML).

These trades are crowded (thanks,
[Leopold](https://fortune.com/2025/10/16/the-ai-investing-boom-gets-its-posterboy-meet-leopold-aschenbrenner/)),
but if you're as pilled as the average [Constellation](https://www.constellation.org/) member,
they're probably still good. I don't have much money in them.

The rest of this section is complicated; the educated reader should explain why I'm wrong in the
comments.

It's not clear to me that stock _indices_ go up astronomically during the singularity.

Let's imagine that tomorrow someone discovers Earth Prime, which you can teleport to effortlessly,
with all the same natural resources as Earth. Should the market go up? On the one hand, every
company that, e.g., drills oil is going to be able to drill a lot more oil. But why should the
market reward me for having stocks and not _cash_ before this news broke? My cash will also become
super valuable! So many new businesses!

One way to model this is that expected cash flows went way up for the average company, but also
interest rates went way up. So _time-discounted_ cash flows for the average company remain
identical. And economic theory claims we should value companies based on their time-discounted cash
flows.

This argument is a little galaxy-brained. After writing it, I learned that a real economist tried to
answer this question rigorously in 2005, and found that
[GDP growth doesn't cause equity prices to increase](https://site.warrington.ufl.edu/ritter/files/2015/04/Economic-growth-and-equity-returns-2005.pdf),
i.e. that my hunch is correct.

By the same analysis, the market may never spike during the singularity.

_By the same analysis, it may not crash if we pass a
[pacing bill](https://darioamodei.com/post/we-must-pace-the-frontier)._ Please, please, tell your
senator.

## Coda

Why do stonks ever move? It's a bit of a mystery to me. The only sensible reason I can think of is:
capital could go to equities in the S&P 500, and it could go to any other investment. The biggest
other sink of capital is government bonds. So the market should go down on news of 'government needs
to borrow money' and up on the opposite. This is, empirically, not at all how the S&P 500 moves. I
remain confused.

{@fedfunds}: Board of Governors of the Federal Reserve System, "Federal Funds Effective Rate,"
monthly, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/FEDFUNDS>

{@realgdp}: U.S. Bureau of Economic Analysis, "Real Gross Domestic Product," percent change from
preceding year, averaged over 1970 to 2020. <https://fred.stlouisfed.org/series/A191RL1A225NBEA>

{@cpi}: World Bank, "Inflation, consumer prices for the United States," annual, averaged over 1970
to 2020. <https://fred.stlouisfed.org/series/FPCPITOTLZGUSA>
