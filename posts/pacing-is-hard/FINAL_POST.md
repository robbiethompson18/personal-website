---
title: Pacing Is Hard, People Contradict Themselves.
date: 2026-12-05
draft: false
rating: 2
---

Two more slightly unrelated thoughts.

## Pacing is Hard

Everyone and their mother has a pacing proposal these days. My biggest update from thinking about
pacing only a little bit is that doing so is hard.

### Compute Caps

The simplest pacing proposal is a cap on R&D compute. Frontier labs would only be allowed to spend,
say, 10% of their compute trying to 'make algorithmic progress.'

This is much easier said than done!

- Does creating new synthetic datasets count as R&D?
- Does training a new model count? Hopefully it doesn't: if US AI progress is driven by having
  massive models, that means China can't catch up, because they don't have the compute to train such
  big models. If, God forbid, they did get their hands on the weights of a massive model, they would
  have a harder time finetuning it and running inference on it to do more AI R&D.
- But if you count training as 'not R&D,' then definitions can be gamed: "I just spun up another RL
  run, we have 10,000 swarms of Claude trying to prove $P \neq NP$ and we'll do GRPO on the result."

A more airtight version of compute caps: insist that everything outside your 10% capped compute is
verified inference on a model whose weights you've hashed and committed to. Said inference must be
served externally. Even this might not suffice: maybe Mercor uses your inference to build new RL
environments. Some other client does pretraining research and sells you the results.

I trust organizations like METR to force AI labs to follow the spirit of the law here. Compute caps
would work domestically. But the CCP does not trust METR.

### Reverse Deployment Lags

Reverse deployment lags (see [Dwarkesh](@dwarkesh)) could be more rigorously enforced. You hash
weights when you publicly release a model, do some ZK-SNARK magic to prove that you're still serving
that same model in the future, and <!-- @claude filler --> don't let researchers use the model at
all internally. You are still reliant on METR to check what your researchers are up to, and you
still lose to the Mercor loophole, but the lines are a bit brighter.

<blockquote class="twitter-tweet"><p lang="en" dir="ltr">The best part about Dwarkesh&#39;s proposal is that we could vaguepost to lab employees about how good the new model is</p>&mdash; Adam Karvonen (@adam_karvonen) <a href="https://twitter.com/adam_karvonen/status/2128392540902879438" target="_blank">December 2, 2026</a></blockquote>
<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>

Neither plan has rigor on the level of [AI 2040](@ai2040), disappointingly.

<!-- @robbie done (was "r: add link plz" on the "link AI 2040" review comment): linked AI 2040: Plan A (AI Futures Project, July 2026) as a source; def at the end of the file. -->

## Contradictions from the Normies

Normies keep yammering about how AI lab hacking incidents are all 'marketing stunts,' that any
pacing proposal is an attempt at 'regulatory capture.' In the same breath, they'll insist that the
labs be regulated or nationalized because they aim to automate all jobs and replace the government
with machine God. Pick a lane! You are allowed to insist that AI labs be regulated, but labs can't
ask for this themselves?

People are so adversarial towards tech CEOs and other rich people. _Mark Zuckerberg **must** be
trying to trick me, the only way I can defend my self-interest is to push for whatever he doesn't
want._ This is possibly<!-- @claude hedge r:idc --> meta-rational. Maybe you do believe that Mark
Zuckerberg is so smart that he could almost always trick you into doing things against your own
self-interest. If you hold this worldview, admit it, even though it largely disqualifies you from
particpating in the object-level debate.

Another one: these AI companies are wrecking the economy because they're going to take our jobs. And
they're wrecking the economy because they're creating a big fat bubble. But also, if we pause, that
will wreck the economy too, because the stock market will crash!

If we pause AI development, the stock market will probably<!-- @claude hedge --> crash. But interest
rates are so high right
now;<!-- @claude uncited: no rate or source given, and the Fed argument rests on it r:idc--> I
expect<!-- @claude I think r: idc--> the Fed to lower them very quickly, boosting asset prices
again. Even if it doesn't recover: we can't let people turn a huge profit by taking massive societal
risks, and then use said profit as a shield against reversing their actions. Pay for your moral
hazard. Maybe we should be _happy_ to crash the valuations of everyone involved in AI!

And our jobs are going to be taken. The only question is when.

@c can you link a tweet I reposted yesterday about simulations being more genuince?

@robbie (re "can you link a tweet I reposted"): Couldn't find it. Your X handle isn't anywhere in
this repo, dotfiles or ~/.claude/docs, Twitter's public syndication endpoint is rate-limiting me
(429), and web search turns up nothing on "simulations more genuine". Paste the tweet URL or your
handle here and I'll link it.

{@dwarkesh}: Dwarkesh Patel (2026), "Anthropic & OpenAI should release their secret internal
models." <https://www.dwarkesh.com/p/no-internal-external-gap>
