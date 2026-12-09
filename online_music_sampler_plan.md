# Online Music Sampler — Project Plan

## Product idea

Inspired by kilodeluxe’s video remixes, the sampler turns separate performances into one playable loop. The screen shows four tracks — **Drums**, **Bass**, **Chords**, and **Vocals** — with a source preview and creator credit on each. Click **Remix** to get a new combination, lock the parts you like, and reroll the others while the loop plays.

The long-term goal is to discover performances on YouTube and TikTok, classify their audio, and draw at random from clips that fit the current mix. The first prototype uses a curated library to test whether people enjoy the remixes and want to keep exploring.

## Project references

| Reference | Role in the sampler |
| --- | --- |
| [Samplette](https://samplette.io/) | Use it to discover candidate source material for the clip library. Save promising links and verify reuse permissions before adding any clip. |
| [In Bb 2.0](https://www.youtube.com/watch?v=11uI-uy33uU) | Use it as the main concept and interface reference. Keep the individual performers visible on one page while their parts play together, and give each performance its own track controls. |
| [Unmixer](https://zenodo.org/records/3527938) | Use its loop extraction and tempo-matching approach as a reference for finding usable sections and preparing them for playback. |
| [AutoMashup](https://arxiv.org/abs/2508.06516) | Use its vocal and accompaniment alignment workflow as a reference for automatically fitting a vocal take into an existing mix. |
| [Neural Loop Combiner](https://arxiv.org/abs/2008.02011) | Use its compatibility models as a reference for ranking replacement clips by how well they fit the tracks already playing. |

## First experiment with 12 videos

Collect three clips each of drums, vocals, piano chords, and basslines. Trim and align one clip per track by hand to make an eight-bar mix. Swap in the two alternatives for each track one at a time and log changes to the downbeat, tempo, trim points, chord fit, phrasing, and gain. Use those results to decide which steps to automate first and which of the research approaches to try.

## First playable version

- Generate an eight-bar loop in 4/4. Start with one groove and one chord progression so the first library has plenty of compatible combinations.
- Expand the 12-video reference set to roughly 24 usable clips, about six per track, from original recordings or material with verified permission for the intended use. Favor solo performances and store the source URL, creator, and permission record with each clip.
- Show each clip’s source preview, track name, and creator. Provide play, stop, mute, solo, volume, lock, and reroll controls.
- Keep playback synchronized on a shared transport. Queue a reroll for the next loop boundary once the replacement audio is ready. If the library has no compatible replacement, keep the current clip and tell the user.

## Audio preparation and ML

1. **Prepare a reference set.** Extract audio from approved source files with FFmpeg. Hand-label the track role, tempo, first downbeat, loop boundaries, and key or chord progression where applicable. Save an approved eight-bar section and the matching video time range.
2. **Suggest a track role.** Evaluate a pretrained audio tagger such as YAMNet on the reference set. Map instrument and singing tags to the four tracks, then review ambiguous clips and clips with backing tracks. Measure where the model confuses roles before deciding whether a small classifier trained on audio embeddings is worthwhile.
3. **Estimate musical timing.** Use beat-tracking tools to suggest BPM and beat positions, and verify the first downbeat and loop boundaries by ear. For bass, chords, and vocals, review harmony against the reference progression. Two clips in the same key can still clash if their chords change at different points.
4. **Render playback assets.** Apply small pitch-preserving tempo adjustments offline where needed. Render each clip at its target tempo with the same eight-bar duration, set a sensible starting gain, and check the loop seam for clicks or cut-off phrases.

Keep a clip manifest with the approved role, predicted tags and confidence, source information, loop timestamps, BPM, groove, key or progression, audio asset path, and default gain. Generate it with a local Python preparation script and load it in the browser as JSON.

## Remix and playback

1. If no tracks are locked, select a drum clip to set the tempo and groove. Choose a supported chord progression with compatible bass, chord, and vocal clips.
2. Filter candidates by track role and approved timing. Match bass, chords, and vocals by harmonic fit and phrasing. Draw randomly from the compatible candidates and avoid immediately repeating the current clip when another option exists.
3. When a user locks a track, preserve its clip and the mix settings it depends on. When the user rerolls one track, use the other three to constrain the draw.
4. Use React and Web Audio for the prototype. Decode audio before scheduling it against a shared `AudioContext` clock, and use per-track gain controls and master headroom. Show source thumbnails first and add synchronized video previews using the approved video segments. The audio transport drives playback timing.

## Build milestones

| Milestone | Deliverable | Completion check |
| --- | --- | --- |
| 1. Prove the sound | One four-part mix assembled from approved, hand-trimmed clips | All four parts stay aligned across repeated loops and the seam sounds clean. |
| 2. Build the sampler | Four browser tracks with transport, source credits, and remix controls | A user can lock bass and drums, reroll vocals or chords, and hear the change on a loop boundary. |
| 3. Add audio analysis | A script that suggests roles and timing and writes a reviewable clip manifest | Compare predictions with hand labels and record role errors, unusable clips, and timing corrections. |
| 4. Test the library | A larger pool of compatible clips and a listening session | Listen to 20 generated mixes and record clashes, timing problems, and obvious level jumps. Observe whether testers keep a part and reroll another without prompting. |
| 5. Pilot online discovery | One platform feeding a review queue for candidate performances | A candidate can move from discovery through permission review, audio analysis, and approval into a playable track with credits. |

## YouTube and TikTok discovery

Start with one platform and search for solo performances by instrument or vocal type through supported discovery methods. Store candidate links and creator details, then request original files through a creator submission workflow or use media assets obtained through an authorized path. Verify platform access and permission to remix, play, and publish the assets before a clip enters the library. Run approved media through the same analysis and review pipeline as the curated clips. As the catalog grows, expand the tempo and progression groups and randomize among eligible performances.
