---
title: Vibe Projects
date: 2026-12-01
draft: false
---

Claude has built me so many things. Using my computer is so much more joyful thanks to him.

## My Keyboard and Hammerspoon

I have a [Kinesis Freestyle Edge](https://kinesis-ergo.com/shop/edge/). Claude flashed all the
macros for me. I hit the right space key and then a letter to open any app. For example, macro + s
opens up Slack.

<img src="kinesis-freestyle-edge.jpg" alt="Kinesis Freestyle Edge RGB, with the eight macro keys down the left edge" style="display: block; width: 70%; margin: 1.5rem auto">

I use the left hotkey for things I type frequently, e.g. my emails. Plus a hotkey for Wispr Flow.

I love these keyboards so much that I have three of them.

I have lots of other hotkeys configured with [Hammerspoon](https://www.hammerspoon.org/) for, e.g.,
snapping windows to full size.

Repo: [dotfiles/kinesis](https://github.com/robbiethompson18/dotfiles/tree/main/kinesis) (keyboard
layout) and
[dotfiles/hammerspoon](https://github.com/robbiethompson18/dotfiles/tree/main/hammerspoon) (what the
keys do)

## Agent Tunnel

I hate that it's hard to make Claude talk to Codex talk to Gemini. So I built
[a tiny tunnel](https://github.com/robbiethompson18/agent-tunnel) for them that's effortless to
use.<!-- @claude superfluous: the Repo: line below repeats this link R: remove link in this paragraph plz-->

Repo: [agent-tunnel](https://github.com/robbiethompson18/agent-tunnel)

## Voice Coach

I built myself a voice coach. I get instant visual feedback on whether I'm on-key (read: how far
off-key I am). I have had almost no time to use this but I'm excited to!

Repo: [voice-coach](https://github.com/robbiethompson18/voice-coach)

## ZZZAgentBoard

I wanted to honeypot OpenAI agent swarms into interacting with me, so I built a website where I will
automatically pay crypto for solutions to Erdos problems. Sadly, I got no swarms, only random
students in Australia. But I did submit an Erdos solution to
[erdosproblems.com](https://www.erdosproblems.com/32), which they ignored.

Repo: [ZZZAgentBoard](https://github.com/robbiethompson18/ZZZAgentBoard)

## Sapient

I built myself an app to learn and do spaced repetition. Claude grades my responses to questions
like "write down the formula for mutual information" or "how many GB of VRAM in an H100." I learned
a lot of chemistry and information theory this way.

Repo: [sapient](https://github.com/usebitscorp/sapient), live at
[sapient.school](https://sapient.school)

## Keystroke Logging

I log every keystroke I make so that I can see how long I work each day, and on which apps. My high
score: 98,325 keystrokes on October 31 over 13.4 hours, when I was writing up my
[Neel Nanda MATS exploration phase project](https://nn-sprint-writeup.pages.dev/).

Repo: [cognitive-tests](https://github.com/robbiethompson18/cognitive-tests) (the logger is
`hammerspoon/typing-speed-logger.lua`)

## Gvim

I wrote a tiny webapp which wraps Google Docs and lets me write them in vim. I have a Claude skill
to watch my writing on a doc and fill in data for me. For example, I might write:

> My keyboard costs \$x, you can buy one on [Amazon](link) // @c fill in link and \$ amount, and
> leave a comment explaining if Amazon is correct place to purchase

Repo: [gvim](https://github.com/robbiethompson18/gvim)

## My Website

My website has glorious styling, which you are now enjoying. Writing it is also a treat; I use the
same Claude commenting trick as above.

Repo: [personal-website](https://github.com/robbiethompson18/personal-website)

## Claude Code Mods

Some ways using Claude Code is smoother for me:

- I have a bash alias for each account I use (`clp` for personal, `clr` for my Redwood account,
  etc.)
- I have a watcher that kills processes that take up more than 16 GB of RAM, because Claude kept
  crashing my Mac.
- Everything always goes to remote control so I can access from my phone.
- Claude has a little status bar so I can see what he's up to.

<img src="claude-status-banners.jpg" alt="Five Claude Code sessions in iTerm, each with a colored state banner above its prompt: SUB, BLOCKED, FINAL RESULTS, a stack of NON-BLOCKING QUESTIONs, INTERMEDIATE RESULTS" style="display: block; width: 70%; margin: 1.5rem auto">

<!-- @robbie done (was "@c 30% smaller here too plz!"): 70% width, centred, same as the keyboard photo -->

Repo: [dotfiles](https://github.com/robbiethompson18/dotfiles) (`bin/oom-guard`, `bin/cc-state`,
`claude/`)
