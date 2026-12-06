---
title: pacing-is-hard
date: 2026-12-05
draft: true
rating: 1
---

Everyone and their mother has a pacing proposal these days. My biggest update from thinking about
pacing only a little bit is that doing so is hard.

## Compute Caps

The simplest pacing proposal is a cap on R&D compute. Frontier labs would only be allowed to spend,
say, 10% of their compute trying to 'make algorithmic progress.'

This is much easier said than done!

- Does creating new synthetic datasets count as R&D?
- Does training a new model count? Hopefully it doesn't: if US improvements are driven by having
  massive models, that means China can't catch up, because they don't have the compute to train such
  big models. If, God forbid, they did get their hands on the weights of a massive model, they would
  have a harder time finetuning it and running inference on it to do more AI R&D.
- But if you count training as 'not R&D,' then definitions can be gamed: "I just spun up another RL
  run, we have 10,000 swarms of Claude trying to prove P!=NP and we'll do GRPO on the result."

A more airtight version of compute caps: insist that everything outside your 10% capped compute is
verified inference on a model whose weights you've hashed and committed to. Said inference must be
served externally. Even this might not suffice: maybe Mercor uses your inference to build new RL
environments. Some other client does pretraining research and sells you the results.

I trust organizations like METR to force AI labs to follow the spirit of the law here. Compute caps
would work domestically. But I do not think that the CCP trusts METR.

## Deployment Lags

- Chyna ...
