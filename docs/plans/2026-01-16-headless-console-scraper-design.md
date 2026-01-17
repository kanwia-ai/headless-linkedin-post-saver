# Headless Console Scraper Design

**Date:** 2026-01-16
**Status:** Approved
**Goal:** Automate downloading 2 years of saved LinkedIn posts without detection

## Overview

A single JavaScript file that runs in the browser console while on the LinkedIn saved posts page. It clicks through each saved post, extracts full content, and saves to localStorage with resumption support.

## Key Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Execution context | Browser console script | Zero detection risk - uses real browser session, fingerprint, cookies |
| Authentication | None needed | Runs in already-authenticated browser |
| Extraction method | Click-through each post | Complete data including comments, mimics real user |
| Pacing | Conservative (8-15s random delays) | Avoids rate limiting, ~200-300 posts per session |
| Comment handling | Pattern-based skip | Skip comments on engagement bait posts to avoid thousands of "SEND" comments |

## Architecture

### Single File Structure

```
linkedin-post-saver-headless.js
├── CONFIG
│   ├── DELAY_MIN: 8000 (ms)
│   ├── DELAY_MAX: 15000 (ms)
│   ├── POSTS_PER_SESSION: 250
│   └── ENGAGEMENT_BAIT_PATTERNS: [...]
│
├── EXTRACTOR (adapted from existing extractor.js)
│   ├── extractPost()
│   ├── extractAuthor()
│   ├── extractContent()
│   ├── extractComments()
│   ├── extractEngagement()
│   ├── extractMedia()
│   └── isEngagementBait()
│
└── CONTROLLER
    ├── scanSavedPostsList()
    ├── scrollToLoadMore()
    ├── processNextPost()
    ├── saveProgress()
    ├── loadProgress()
    └── downloadPosts()
```

## Engagement Bait Detection

Skip comment extraction for posts matching these patterns (case-insensitive):

```javascript
const ENGAGEMENT_BAIT_PATTERNS = [
  /comment.{0,20}(to get|below|and i'll send|for access|to receive)/i,
  /drop a.{0,10}(comment|emoji|yes)/i,
  /dm me|send me a dm/i,
  /reply with/i,
  /type.{0,10}(yes|interested|send)/i,
  /want (this|it)\??/i,
];
```

Behavior:
- Pattern match → extract post content, skip comments
- No match → extract post + all comments
- Log flagged posts for review

## Resumption Logic

### localStorage Schema

```javascript
{
  capturedPostIds: Set<string>,     // Post IDs already captured
  lastCapturedIndex: number,         // Position in list
  posts: Array<Post>,                // Extracted post data
  sessionStarted: ISO8601,
  lastActivity: ISO8601
}
```

### On Script Start

1. Load state from localStorage
2. Scan visible saved posts list
3. Cross-reference with `capturedPostIds`
4. Skip already-captured posts
5. Continue from first uncaptured

### Handles

- Browser closed mid-session → resumes from last position
- New posts saved since last run → captures new ones (appear at top)
- Deleted/unsaved posts → skips gracefully
- Different device → starts fresh (can import previous JSON export)

## User Interface

### Commands

| Command | Description |
|---------|-------------|
| `startCapture()` | Begin/resume extraction |
| `stopCapture()` | Pause gracefully after current post |
| `getProgress()` | Show captured count vs remaining |
| `resetProgress()` | Clear localStorage, start fresh |
| `downloadPosts()` | Export all captured posts as JSON |

### Console Output

```
[LinkedIn Saver] Starting capture...
[LinkedIn Saver] Found 847 saved posts, 0 already captured
[LinkedIn Saver] Processing post 1/847: "Why most frameworks fail..."
[LinkedIn Saver] ✓ Captured (12 comments)
[LinkedIn Saver] Waiting 11.3s...
[LinkedIn Saver] Processing post 2/847: "I spent 10 years..."
[LinkedIn Saver] ✓ Captured (skipped comments - engagement bait detected)
...
```

## Workflow

### First Run

1. Open Chrome, go to linkedin.com/my-items/saved-posts/
2. Open DevTools (Cmd+Option+J)
3. Paste script into Console, press Enter
4. Run `startCapture()`
5. Let it run (can use other tabs, just don't close this one)
6. After ~200-300 posts or when done, run `downloadPosts()`

### Subsequent Runs

1. Same steps - script auto-detects previous progress
2. Run `startCapture()` - continues where left off
3. For 2 years of posts, expect 2-4 sessions over a few days

## Detection Avoidance

### Built-in Protections

| Technique | Implementation |
|-----------|---------------|
| Real browser session | Console script = your actual Chrome, cookies, fingerprint |
| Human-like timing | Random 8-15s delays between posts |
| Session limits | 250 posts max per session, matches organic browsing |
| Natural navigation | Uses click events, not direct URL manipulation |
| No parallel requests | One post at a time, sequential |

### What We Avoid

- Headless browser signatures (Puppeteer/Playwright detection)
- Cookie injection from external sources
- Unusual request patterns
- Missing browser APIs
- Fingerprint mismatches

## Output Format

Matches existing extension format for compatibility:

```json
{
  "id": "7291234567890",
  "url": "https://linkedin.com/feed/update/...",
  "capturedAt": "2026-01-16T10:30:00Z",
  "author": {
    "name": "Author Name",
    "headline": "CEO at Company",
    "profileUrl": "https://linkedin.com/in/author"
  },
  "content": "Full post text...",
  "postedDate": "2025-11-15T08:00:00Z",
  "engagement": {
    "reactions": 1234,
    "comments": 89,
    "reposts": 45
  },
  "comments": [...],
  "commentsSkipped": false,
  "engagementBaitDetected": false,
  "media": [...],
  "sharedArticle": {...}
}
```

## Dependencies

None. Pure JavaScript, runs in browser.

## Future Enhancements (Out of Scope)

- Embedding generation for semantic search (separate post-processing script)
- Automatic scheduling (would require extension, not console script)
- Cross-device sync (would require backend)
