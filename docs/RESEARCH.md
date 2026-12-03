# Why v2 works the way it does

Checked on 2026-10-15. Every design rule below maps to a source. The studies are small and short (tens to a few thousand people, one to thirteen weeks), so trust the direction more than the exact numbers.

## What went wrong in v1

- Scroll locking patched `scroll`, `scrollTo`, `scrollIntoView` and `focus` in the page's own JS world. It also blocked wheel, touch, keys, `mousedown` and `pointermove`, and reset scroll positions across up to 900 containers. Modals, dropdowns, text boxes, video scrubbing and maps broke, and most of the commit history was fixes for those side effects.
- Feed hiding needed hand-kept CSS selectors for 13 sites. The selector review on 2026-08-22 had to leave Reddit, Facebook, LinkedIn, Threads, GitHub, X and TikTok selectors as "unverifiable".
- Neither mechanism is what changes behaviour in the research below.

## Design rules and evidence

| v2 rule | Evidence |
| --- | --- |
| Pause before a feed, with an easy way out | one sec field experiment (PNAS 2023, n=280, 6 weeks): attempts to open target apps fell 37%, and people backed out at 36% of prompts. The dismiss option did more than the delay. |
| Ask what you're there for, then remind you of it | Lyngs et al. (CHI 2020, n=58): goal reminders cut time on Facebook (median 27 → 15 min/day) and visits (29 → 11/day). Removing the newsfeed only made visits shorter. |
| Hiding feeds is a helper, not the core | Same study: newsfeed removal mostly shortened visits, and some people worried about missing information. |
| Time-boxed passes and slow loosening | Allcott, Gentzkow & Song (AER 2022, n≈1,900): self-set limits that couldn't be overridden right away cut use substantially. They estimate self-control problems cause 31% of social media use. |
| Make turning it off slow | Haliburton et al. (CHI 2024, n=1,039, ~13 weeks of one sec use): people take breaks from the intervention and quickly fall back into overuse. |
| Check-ins during long scrolling | CHI '25 "Scrolling in the Deep" (n=72) and the 2026 Ulm study (n=104) both intervene after about 15 min of continuous scrolling. |
| Escalate from a card to a gradual grey fade | Ulm 2026: a plain pop-up stopped people fastest (median 7 s) but its effect wore off. Gradual visual friction was slower (56 s) but the most tolerated. |
| Vary the wording, require an action at level 2 | HabitLab (Kovacs et al., CSCW 2018): rotating interventions beat static ones. Bravo-Lillo et al. (SOUPS 2014): habituation cut responses to dialogs about 3×, and forcing interaction held them up. |
| Check in sooner after a return | Ulm 2026: 12–14% of sessions started scrolling again within 5 minutes of stopping. |
| One short at a time, with the feed behind a gate | Infinite scroll and autoplay remove natural stopping points. The Ulm and CHI '25 studies target exactly the short-video platforms (Shorts, Reels, TikTok). Allowing a single linked video keeps intentional use and blocks only the loop. |
| Detect short-video feeds, not every long page | A detector for all infinite scroll fired on too many ordinary sites in daily use (user feedback, 2026-10-15). The direct case for it was weak anyway: Slate's own test showed about 9% more time on site with infinite scroll. |
| Stay calm, don't nag | Several of the papers above report reactance. People drop tools that feel controlling, and annoying goal reminders were the main complaint in Lyngs. |

## Known gaps

- Phone scrolling isn't covered. For that, use one sec or ScreenZen rather than building something.
- The video-feed sensor can fire on pages with several big autoplaying videos, like a video gallery. The "not a video feed" switch handles this, and it's delayed like every other loosening change.
- The one-at-a-time block assumes the video feed is the page itself or a snap-scrolling container. A site that scrolls its feed some other way still hits the URL backstop, but only after the next video starts.
- Gate routes need updating when a site moves its feed to a new path. That happens far less often than markup changes.

## Sources

- one sec / PNAS: https://pmc.ncbi.nlm.nih.gov/articles/PMC9974409
- Haliburton et al., CHI 2024: https://mcml.ai/publications/hgr+24/
- Lyngs et al., CHI 2020: https://arxiv.org/abs/2001.04180
- Allcott, Gentzkow & Song, Digital Addiction: https://www.nber.org/papers/w28936
- Scrolling in the Deep, CHI 2025: https://arxiv.org/abs/2501.11814
- Can't Stop, gradual interventions (Ulm 2026): https://arxiv.org/abs/2607.15818
- HabitLab, CSCW 2018: https://hci.stanford.edu/publications/2018/habitlab/habitlab-cscw18.pdf
- Bravo-Lillo et al., SOUPS 2014: https://www.usenix.org/conference/soups2014/proceedings/presentation/bravo-lillo
- Slate infinite scroll test: https://www.slate.com/blogs/the_works/2016/03/25/slate_s_infinite_scroll_implementation_explained.html
- no-doomscroll filter lists: https://github.com/ZenPrivacy/filter-lists/tree/master/no-doomscroll
- v1 research notes: [archive/v1/RESEARCH.md](archive/v1/RESEARCH.md)
