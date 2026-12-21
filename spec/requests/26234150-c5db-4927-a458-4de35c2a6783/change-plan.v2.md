# Change plan: amp-transcript-audit, spec version 1 to 2

Request: http://127.0.0.1:3002/requests/26234150-c5db-4927-a458-4de35c2a6783

Why it changed: Version 2 takes the owner's name and username out, so the outcome spec can be copied into a public repo (the owner's rule: nothing public names them). AC3 uses a made-up user, alex; the problem statement and current process no longer name the owner. Nothing else changes.

## What changed

- problemStatement, changed: To audit an agent thread, for example to find the hard-reset, discard, removal and merge commands it ran, or to show that I really approved a merge in my own words, I ask questions of the transcript by hand with read_thread, one thread at a time. The answers come from a model, so I cannot be sure they are complete or exact. (was: To audit an agent thread, for example to find the hard-reset, discard, removal and merge commands it ran, or to show that I (mellens) really approved a merge in my own words, I ask questions of the transcript by hand with read_thread, one thread at a time. The answers come from a model, so I cannot be sure they are complete or exact.)
- acceptanceCriteria, changed: AC3: Given user alex and the words "merge it", it quotes only human messages from alex containing them, with timestamps, and never assistant or relayed messages (was: AC3: Given user mellens and the words "merge it", it quotes only human messages from mellens containing them, with timestamps, and never assistant or relayed messages)

## What it affects

- problemStatement: Check the app's CLAUDE.md purpose and README still say what it is for.
- acceptanceCriteria: Write a test (or a manual check) for each added or changed criterion first, and drop the tests of a removed one. The acceptance map beside this request's outcome spec (acceptance.json) is rewritten in review.

## Every revision

- Agree with the user any change to inputs, settings, output or delivery in spec/app-spec.json; do not guess.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Keep amp-transcript-audit.app-definition.json, at the repo's root, in step with the app's settings: it lists each one and whether it is secret, ships in the package (the manifest's additionalFiles), and readiness checks it against the type. An app built before app definitions has none: write it as docs/contracts/app-definition.md in the Factory says, and list it in additionalFiles.
- Bump the manifest's version.
- Change the finished code only where this plan says; keep everything else as it is.
