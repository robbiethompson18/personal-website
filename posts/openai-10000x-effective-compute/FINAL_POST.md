---
title: Did OpenAI Scale Effective Compute 10,000x in 2026?
date: 2026-12-04
draft: false
rating: 3
---

Brendan Halstead proposes that OpenAI is currently
[growing effective compute at a rate of 100x to 10,000x per year](https://x.com/bphalstead/status/2126180913671188694).
This implies 30x to 3,000x of software compute multiplier annually.

My bullshit detector screams at the top of its lungs. Imagine the annual rate of progress since
OpenAI trained GPT-3 in 2020 was 10,000x: then it was trained on [3.1e23 flops](@brown), today it
would take 1/3rd of a flop. If you instead use 100x, you find that today GPT-3 would take 3.1e11
flops, or 300 H100-microseconds.

Let's hackily measure compute efficiency growth in several ways.

## Method I: Perplexity Reports and the Scaling Laws Paper

Here we extrapolate from Jakub Pachocki's recent blog post,
["Perplexity and Intelligence" (2026)](https://openai.com/index/perplexity-and-intelligence/).

1. Frontier lab compute and max training run size grows ~3x per year. (Based on
   [Epoch's previous reporting](https://epoch.ai/data-insights/anthropic-openai-compute-spend-growth).)
   Assume that each model on Jakub's graph follows this law exactly, eg that it is
   $3^{\text{years
   elapsed}}\times$ bigger than the previous model. We thus have an estimate for
   'actual flops used to train this model.'
2. Use scaling laws (from e.g.
   [the Chinchilla paper, Hoffmann et al. (2022)](https://arxiv.org/abs/2203.15556)) to estimate
   model size and flops you would need to train a model with this perplexity, assuming a 2022 model
   recipe. We have to make our own assumptions about exponents[^exp] and irreducible loss.[^il]
3. The ratio of (2) over (1) is 'algorithmic improvement since 2022,' which we can plot on a log
   scale over time.

[^exp]: We use the same exponents as the Chinchilla paper.

[^il]:
    We use .65 as the floor for OpenAI, just below the .68-.7 window Pachocki names as the next
    capability level. For Anthropic we put the floor the same fraction below its newest model's
    loss, which gives .199. Final multipliers are very sensitive to our choice here. The shape of
    the graph is not.

![Method I's algorithmic improvement since GPT-3.5 for each OpenAI model, at a loss floor of 0.65, with actual FLOPs from a 3x per year line and from Epoch](charts/method-1-algorithmic-improvement.png)

This looks pretty<!-- @claude filler r:idc --> silly. Obviously I made a lot of assumptions here,
but it does update me towards pretraining progress speeding up a lot recently.

Let's make the same graph with
[the new data that Anthropic just published](https://www.anthropic.com/research/measuring-capabilities-pacing-frontier):

![Method I's algorithmic improvement since Claude 2 for each Anthropic model, at an assumed loss floor of 0.199, with actual FLOPs from a 3x per year line and from Epoch](charts/method-1-anthropic-algorithmic-improvement.png)

## Method II: NCRI and Scaling Laws

Possibly we don't believe OpenAI or Anthropic's perplexity reporting because they Goodharted this
metric.

The next best public proxy for pretrain quality that I know of is Neel Nanda's
[No-CoT Reasoning Index (NCRI)](https://github.com/neelnanda-io/nocot-bench).

We expect NCRI to improve linearly over time alongside $\log(\text{compute})$. In reality, we see:

![NCRI 15.2 against release date for every OpenAI and Anthropic model, with a line through each lab's best score so far and a least-squares trend through those scores](charts/ncri-over-time-openai-anthropic.png)

This looks more sane. The SF rumor mill party line is "OpenAI sucked at pretraining for the past few
years, but in 2026 they figured it out. Anthropic has always been good at it." This graph agrees.

## Method III: Algorithmic Progress on NanoGPT

Keller Jordan has been running the
[NanoGPT Speedrun](https://github.com/KellerJordan/modded-nanogpt) since June 2024. This benchmark
is tremendously clean: with fixed compute, how fast can you achieve a fixed pretrain loss?

![Method III's algorithmic efficiency on the NanoGPT speedrun on a log scale, with the first record (45 minutes, May 2024) as 1x, reaching 68x in August 2026, 6.5x per year on average](charts/method-4-nanogpt-speedrun.png)

6.5x per year is a much more reasonable rate of progress. Either not much is leaking, or our
estimates for the labs are too high.

## Method IV: Recreate Brendan's Analysis

Brendan uses a scaling laws with _no irreducible loss floor_ and gets 10,000x. No floor massively
biases progress _down_, a reasonable floor would find a much higher rate of progress. I disbelieve
his analysis as a result.

The only simple datapoint we get from him: MAI-2 is ~10x more efficient than MAI-1 and was trained 3
months later, implying annual algorithmic progress of 10,000x. I don't read much into this either;
it's one datapoint and MAI had lots of catch-up progress to harvest.

<!-- @robbie done: x and y. MAI Base 1 released June 2026; MAI Base 2 trained Aug-Sep 2026 (Microsoft AI, "Frontier Pre-training at Microsoft AI"), so ~3 months. 10x per 3 months = 10^4 = 10,000x/yr. Microsoft's own 6.3-12.7x gives 1,600x to 26,000x/yr. -->

## Synthesis:

The massive pretraining progress we see is on internal monorepos and NCRI. Neither of these should
obey quite the same scaling laws as the webtext in the original Chinchilla paper. Both favor a
pretrain that is differentially good at coding and making multi-step logical inferences.
Colloquially, a shape-rotator would do great at both of these.

Implications:

- Anthropic and OpenAI might<!-- @claude hedge r:Idc --> not have been optimizing this exact loss
  metric for years, so possibly<!-- @claude hedge r: idc --> this massive recent speed-up is
  catch-up.(@c does either blog post say they have been optimizing this exact perplexity on this
  exact dataset for years?)

  @robbie (re "does either blog post say"): OpenAI's does. Pachocki (2026) says its main held-out
  sets have come from the internal codebase "since GPT-3.5", and that this is the number OpenAI
  relies on most to gauge pretraining progress. Kaplan (2026) says Anthropic uses loss "to steer our
  own research", but not for how long or on which data.

- I'm a shape-rotation-elitist: the ability to do logic in your head is upstream of most important
  cognition. The models getting great at this should have huge implications for downstream
  abilities, e.g. solving the Riemann hypothesis.

{@brown}: Brown et al. (2020), "Language Models are Few-Shot Learners," Table D.1. Training GPT-3
175B took 3.14e23 flops. <https://arxiv.org/abs/2005.14165>
