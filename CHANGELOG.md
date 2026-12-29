# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).
The section of a version is the text of its GitHub release.

## [Unreleased]

## [1.33.1] - 2026-12-29

### Changed

- The `network-flow` check refuses what network-flow itself refuses: the app name `Weboberfläche`, invalid targets and paths, `services` as text, connections without a port, negative or fractional ports and a key without a value.
- The path `/` of a hostname counts as the whole host, so a duplicate with an app without a path is reported.

### Fixed

- Vault paths that start with `apps/data/` are reported like those with `kv/data/`, and the hint names a current path.
- With the card at the side, the monitoring section no longer appears twice.

## [1.33.0] - 2026-12-27

### Added

- Read-only sets in the docs navigation.

## [1.32.0] - 2026-12-27

### Added

- Tables in learning notes (`cssclasses: [learning]`) are shown as open lists in the reading view, with one entry per row on phones.

## [1.31.2] - 2026-12-26

### Added

- A message when the note or the entry is missing while saving a song edit.

### Fixed

- Striking and writing in songs: repeated lines, YAML comments and code blocks in lists.

## [1.31.1] - 2026-12-26

### Fixed

- Lyrics: striking, annotations after removed lines, separators in the prompt, line endings and sound groups without an id.
- Schedule and backups: runs in the night of the clock change, `60 min`, a reboot as the reason of a collision and copies that name each other.
- Firewall rules and index: duplicates, line numbers, deleted neighbour notes and settings changed during the first read.
- `validate-vault`: unreadable frontmatter counts as an issue, and every spelling of a code fence is read.

Older versions: [GitHub releases](https://github.com/axelcypher/obsidian-homelab-views/releases).
