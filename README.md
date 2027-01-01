# Bluemoji! 💙🦋

This is the root of the Bluemoji mono-repo. It contains:

- **[/schema](schema/)** for the `blue.moji` schemata.
- **[/api](api/)** The npm `@aendra/bluemoji` client library for uploading, manipulating, rendering Bluemoji.
- **[/server](server/)** In-progress server-side implementation.

Note that this is all very work-in-progress. You won't be able to see Bluemoji until
either Bluesky adds @aendra/bluemoji to the app or a 3rd party dev does similar.

In the meantime, you can play with Bluemoji at:

https://observablehq.com/@aendra/bluemoji-tools

## License

Bluemoji is released under the [MIT License](LICENSE): the lexicons, the
moji.blue AppView and the `@aendra/bluemoji` client library alike.

Some lexicons are vendored from other projects and used under their own MIT
terms:

- `lexicons/app/bsky` and `lexicons/com/atproto`, from
  [bluesky-social/atproto](https://github.com/bluesky-social/atproto):
  Copyright (c) 2022-2026 Bluesky Social PBC, and Contributors (dual-licensed
  MIT / Apache-2.0).
- `lexicons/dev/hatk`, from [hatk](https://tangled.org/hatk.dev/hatk) (MIT).

This covers the code in this repository, not the emoji people publish with it.
Those belong to their creators, who can state terms in each record's `license`
field ([RFC 0006](rfcs/0006-license-and-source.md)).
