# 001: ESLint and Prettier, with TypeScript 6

## Context

The repo needs linting and formatting from the root, before any app code exists.

## Options considered

- **ESLint (typescript-eslint) + Prettier.** Full type-aware rules and a large plugin ecosystem. More dependencies, slower. typescript-eslint 8.77 only supports TypeScript below 6.1.
- **Biome.** One dependency and one config file, much faster, works with TypeScript 7. Limited type-aware rules and fewer plugins.

## Decision

ESLint and Prettier. Felipe's reason: type-aware rules matter more than TypeScript 7. Rules such as `no-floating-promises` catch an un-awaited promise, which in this app could leave a change saved without its activity.

## Consequences

- TypeScript is pinned to `~6.0`.
- Type-aware linting builds type information, so lint gets slower as the code grows.
- Two tools to configure; `eslint-config-prettier` turns off the ESLint rules that would fight Prettier.

## When to reconsider

When typescript-eslint supports TypeScript 7, upgrade TypeScript. Reconsider Biome if lint time becomes a problem and its type-aware rules cover what we rely on.
