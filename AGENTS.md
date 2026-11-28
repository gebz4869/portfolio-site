## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Portfolio and CMS rules

Before changing portfolio layouts, project content, Notion synchronization, or shared rendering, read [`PORTFOLIO_RULES.md`](./PORTFOLIO_RULES.md). Treat the existing site and that document as the source of truth for established visual and CMS behavior. Update the rules only when an explicit design decision changes.

Keep Notion content rendering shared across project pages. Preserve source ordering, nested blocks, rich-text formatting, media captions, and column proportions. Production sync failures must stop the build and must never publish an empty or partial content set. Do not commit or deploy unless the user explicitly asks.
