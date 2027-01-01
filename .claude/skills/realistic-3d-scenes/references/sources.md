# Sources and confidence

Compiled 24 December 2026. Text here is paraphrased, not quoted.

**Main source.** Mr omi, "How to Make Hyperrealistic 3D Using Claude Opus 5.6 (Full Workflow)", https://www.youtube.com/watch?v=-NKUNYqDOvA (from its auto-generated subtitles), with its tool list at https://github.com/mromidev/opus-5.6-workflow.

| Time | Point used |
|---|---|
| 1:30 | Reference pictures first, as guidance rather than something to copy |
| 2:06 | Tools: Claude Code, Blender, MetaHuman/Unreal, Kimodo, scans, Poly Haven, FFmpeg |
| 3:00 | Low-quality blockout for camera and movement; 22 minutes |
| 4:01 | Show less of the monster |
| 4:08 | Skin scans, veins, nails, arm hair; build the full body |
| 4:35 | Find a photo of the real object, then build that |
| 5:00 | One weak light, fog, rain; cloth physics and the leg-through-blanket fix |
| 5:31 | Clay version of every frame, then one realistic picture per second (68, not 2,000) |
| 6:10 | Forest looked like day; lens distortion, then halved; keep some noise |
| 6:39 | 10 cloud GPUs, a little over an hour, $5.72, machines switched off |
| 7:05 | Layered sound from real recordings, timed from the scene's code |
| 9:00 | Driving game: real terrain data, 8-hour unattended run, overnight fix loop |

The video gives almost no numeric settings. Lens, light, material and cloth values in this skill are general practice or were tuned on the bundled example.

**Prompting advice.**
- Anthropic, Prompting Claude Opus 5.6: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6 (official; asking for polish, effort)
- Addy Osmani, Getting the most out of Opus 5.6: https://claude.dev/blog/getting-the-most-out-of-opus-5-6/ (from Anthropic; critique loop, fresh reviewer, detailed follow-ups, offline vs real-time, run times)
- Arqam Waheed, motion videos with Opus 5.5: https://dev.to/arqamwd/how-i-make-motion-videos-with-claude-opus-55-the-full-setup-prompts-and-numbers-2g09 (one practitioner, older model; numbers instead of adjectives, naming banned defaults, Three.js capture)
- Miles Sun, driving Blender through Python: https://dev.to/sunsiyuan/let-an-ai-agent-drive-blender-through-python-no-mcp-kic (headless flags, script as source; author sells a related service)
- JQ Visions on Aidan Stanik's Blender test, Opus 5.5: https://visions.joaoqueiros.com/blog/claude-opus-5-5-blender-mcp-3d-modeling-rigging-animation-workflow/ (staged approvals, short previews)
- Projet Celsius, Opus 5.6 and Blender: https://projetcelsius.com/en/blog/opus-5-6-blender-3d/ (secondhand summary of a one-shot test: floating leaves, cropped lamp)

**Community brief.** A summary of Reddit and Anthropic advice supplied by the user on 24 December 2026. It came without thread links, so its Reddit claims (code-built meshes beating sculpted ones, 30-minute to 16-hour runs, the Sonnet 5.6 comparison) are unverified. Used for: job passes, three detail levels, map set and colour range, glass IOR, hero-asset generators, denoise and dither settings, frame-flicker checks, and the idea for the lint script.

Where it differed from the other sources:
- *Key, fill and rim lights* against the video's *one weak light*: kept both, chosen by subject type.
- *AO map in the material*: used as a dirt mask only, because Cycles already computes occlusion.
- *Bloom and vignette*: optional; distortion and grain stay the default finish.

**Tools.** Kimodo details come from its README: https://github.com/nv-tlabs/kimodo.
