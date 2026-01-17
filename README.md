# LinkedIn Post Saver

**This is for anyone who has ever saved a post on LinkedIn and then wondered how to find it again.**

You know the feeling. You're scrolling through your feed, you see something brilliant—a framework, a hot take, a thread that perfectly articulates something you've been thinking about—and you hit "Save."

Then it disappears into the void.

LinkedIn's saved posts are a graveyard of good intentions. There's no search. No tags. No way to actually *use* all that rich context you've been collecting. Just an endless scroll of posts you vaguely remember saving for "later."

**This extension changes that.**

It helps you systematically capture your saved posts—the full content, the author info, the comments, everything—and export them as structured data. From there, you can:

- **Search semantically** with AI embeddings (finally find that post about "the framework for thinking about frameworks")
- **Build your own tools** on top of your curated content
- **Never lose a post again** by backing up to JSON

Stop letting your saved posts collect dust. Start actually using them.

## Features

- **Auto-capture**: Automatically saves posts when you click LinkedIn's "Save" button
- **Manual capture**: Click the floating button to save any post you're viewing
- **Backfill mode**: Efficiently capture your existing saved posts with visual progress tracking
- **Comments extraction**: Optionally include post comments (toggleable per-post)
- **Multi-provider embeddings**: Generate embeddings using Gemini, OpenAI, or Voyage AI
- **Visual indicators**: See which saved posts you've already captured with color-coded badges
- **Export options**: Export as JSON or with embeddings for semantic search

## Installation

1. Clone this repository:
   ```bash
   git clone https://github.com/YOUR_USERNAME/linkedin-post-saver.git
   ```

2. Open Chrome and navigate to `chrome://extensions/`

3. Enable "Developer mode" (toggle in top right)

4. Click "Load unpacked" and select the cloned folder

5. The extension icon should appear in your Chrome toolbar

## Usage

### Saving Posts

- **Automatic**: Just click LinkedIn's native "Save" button - the extension captures it automatically
- **Manual**: Click the floating 📥 button in the bottom-right corner when viewing a post

### Backfill Mode

To capture your existing saved posts:

1. Click the extension icon and enable "Show 'Next Post' helper"
2. Go to your [Saved Posts](https://www.linkedin.com/my-items/saved-posts/)
3. Posts show green "Captured" or orange "Not captured" badges
4. Click into uncaptured posts and use the helper panel to save them

### Export

1. Click the extension icon
2. Choose "Quick Export (JSON only)" or "Export with Embeddings"
3. For embeddings, configure your API key in Settings first

## Embedding Providers

The extension supports three embedding providers:

| Provider | Free Tier | Model |
|----------|-----------|-------|
| **Gemini** | 1,500 requests/day | gemini-embedding-001 |
| **OpenAI** | Paid only | text-embedding-3-small |
| **Voyage AI** | 200M tokens | voyage-3 |

## Project Structure

```
linkedin-post-saver/
├── manifest.json          # Extension configuration
├── background/
│   └── service-worker.js  # Handles storage and messaging
├── content/
│   ├── content.js         # Main content script
│   ├── extractor.js       # Post data extraction
│   └── ui.js              # Floating button, badges, backfill UI
├── popup/
│   ├── popup.html         # Extension popup
│   ├── popup.js           # Popup logic
│   └── popup.css          # Popup styles
├── settings/
│   ├── settings.html      # API key configuration
│   └── settings.js        # Settings logic
├── export/
│   ├── export.html        # Export page
│   └── export.js          # Export with embeddings
├── lib/
│   └── markdown.js        # Markdown conversion
└── icons/                 # Extension icons
```

## Output Format

Posts are saved as JSON with this structure:

```json
{
  "id": "activity-id",
  "url": "https://linkedin.com/feed/update/...",
  "author": {
    "name": "Author Name",
    "headline": "Author Headline",
    "profileUrl": "..."
  },
  "content": "Post text content...",
  "timestamp": "2024-01-15T10:30:00Z",
  "engagement": {
    "likes": 123,
    "comments": 45
  },
  "comments": [...],
  "links": [...]
}
```

## Headless Scraper (Puppeteer)

For bulk capture of all your saved posts without installing an extension. Uses your system Chrome with human-like behavior to avoid LinkedIn's automation detection.

### Why This Approach?

LinkedIn aggressively detects and blocks automation tools. This scraper avoids detection by:

- **Using your real Chrome** - Same fingerprint, cookies, and session as your normal browsing
- **Human-like delays** - Random 8-15 second waits between actions
- **No headless mode** - Runs in a visible browser window (headless browsers are easily detected)
- **Session limits** - Processes 250 posts max per session to mimic organic behavior
- **Separate profile** - Uses its own Chrome profile so your main Chrome can stay open

### Setup

```bash
cd headless
npm install
npm start
```

First run: Log in to LinkedIn when the browser opens. Your login is saved for future runs.

### Features

- **Resumable** - Progress saved to `state.json`, resume anytime
- **Expands all comments** - Clicks "Load more" to capture all comments
- **Fetches linked articles** - Downloads full text content of shared articles
- **Downloads documents** - Saves PDFs and other attachments to `assets/`
- **Engagement bait detection** - Skips comments on "comment X to get Y" posts
- **12-month cutoff** - Stops at posts older than a year (configurable)

### Output

```
headless/
├── linkedin-saved-posts.json   # All captured posts
├── state.json                  # Progress tracker (for resumption)
└── assets/                     # Downloaded documents
```

### Commands

- `npm start` - Begin/resume capturing
- `Ctrl+C` - Stop (progress is auto-saved)

## Privacy

- All data is stored locally in your browser
- API keys can be stored in session-only mode (cleared when browser closes)
- No data is sent anywhere except to the embedding provider you choose

---

Built with [Claude Code](https://claude.com/claude-code)
