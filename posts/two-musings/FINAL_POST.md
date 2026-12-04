---
title: Two Musings
date: 2026-12-03
draft: false
---

Today all I have to offer you is two disconnected musings. Sorry for the InkSlop.

## I: My Modal Outcome Is a Glorious Transhumanist Future

Several times today people asked for my modal prediction of the next several years with respect to
AI. It is:

> AI companies do not coordinate more than a token pause. One or two state governments pass
> interesting-ish AI pause bills that meaningfully slow down AI development. These bills are
> pre-empted by a paper-tiger federal bill, which, e.g., imposes pre-external-deployment testing
> (which is stupid because the danger is in internal deployment). One lab fooms and hands off
> sometime in 2028. Democratic institutions stay largely intact despite this. Prosaic alignment
> scales to superintelligence. In 2030 less than 1000 Americans die of cancer.

When I say this, I can see my Constellation lunchmates thinking: "what is he doing here then?" The
answers:

- Prosaic alignment scales in ~90% of worlds.
- There are no AI-induced massive geopolitical conflicts in ~95% of worlds.
- No rogue actors use AI to build bioweapons or wage catastrophic cyberwar in 95% of worlds.

In other words, there's at least a 20% chance we're fucked! This is the most important problem in
the world, even though it probably goes great.

No one who works in pandemics thinks there's a 90% chance we die from one next year. Likewise for
nukes. There is no cognitive dissonance in my worldview. But the people around me make me feel like
there is, like it would be crazy to quit your job because there's a 10% chance a billion people die,
but perfectly reasonable if said chance was 99%. I update down on the epistemic health of the
Constellation ecosystem.

## II: China Is Fast Asleep

The largest US datacenters (Stargate, Rainier, Colossus II) are about 1mm H100e of compute, 10-20%
of their respective labs' total compute. The largest Chinese datacenter in Epoch's dataset
([Huawei Horinger](https://epoch.ai/publications/huawei-horinger-china-compute-gap)) is less than
100k H100e. Chinese companies rent compute from larger datacenters in Malaysia with up to 500k H100e
([DayOne Nusajaya](https://epoch.ai/data/ai-data-centers/directory/dayone-nusajaya),
[Bridge MY06](https://epoch.ai/data/ai-data-centers/directory/bridge-data-centres-my06)). All of
China has about [4.6mm H100e](@ifp-china-compute).

[Reuters](https://www.reuters.com/world/china/nvidia-chips-pile-up-hong-kong-china-withholds-import-approval-2026-11-05/)
reports that there are 600k H200s (600k H100e) sitting in warehouses in Hong Kong awaiting import.

WHAT?!? That's 10-20% of [China's _total_ compute](@ifp-china-compute), and they won't let it in
because they want to protect Huawei, to encourage Chinese companies to use local chips? There's
infinite demand for compute! Stick em in datacenters with those
[1.2 terawatts](https://ember-energy.org/latest-insights/global-electricity-review-2026/major-countries-and-regions)
of power you produce (2.3 times as much as the US), rent them to ElevenLabs or TikTok, then make
your domestic AI labs use Huawei's chips anyway.

For those watching at home: not letting these chips in is not stopping Chinese AI labs from using
Nvidia chips. [Will DePue](https://unemploymentlabs.com/checkpoint-forensics) finds that, for almost
every open-weight Chinese model we can track, it was initialized on (and thus almost certainly
trained on) Nvidia chips.

Some other reasons China might not be letting these chips in:

- It's a bluff. The CCP doesn't want US policymakers to know that it's AGI pilled. Blocking this
  import is a costly way to bluff; you can't build the datacenters to house these chips overnight.
- The CCP thinks the chips are backdoored.
- The CCP is busy backdooring the chips.
- It's a lie, the chips are being smuggled somewhere covertly.
- The CCP has very long timelines. (This decision is bad in long-timeline worlds for the reasons I
  stated previously.)

I don't buy any of these. Both US and Chinese policymakers are asleep at the wheel.

I'm doing threat-modeling work right now, and in it I have to make conservative assumptions, ie that
the CCP is smart and will aggressively try to foom if the opportunity arises. One should model
adversaries, well, adversarially. It's important to separate our necessarily aggressive mental model
of China from the real-life slow-and-irrational one.

{@ifp-china-compute}: Fist, Adamson & Pilz (2026), "How to Increase America's AI Lead Over China,"
Institute for Progress. China controls ~4.6mm H100e at end-2026: 1.7mm domestic chips, 0.85mm legal
imports, 1.0mm smuggled, 1.0mm rented overseas.
<https://ifp.org/how-to-increase-americas-ai-lead-over-china/>
