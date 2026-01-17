# Headless Console Scraper Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Create a browser console script that automates downloading saved LinkedIn posts with detection avoidance.

**Architecture:** Single JavaScript file with three modules (CONFIG, EXTRACTOR, CONTROLLER). Runs in browser console on LinkedIn saved posts page. Uses localStorage for state persistence and resumption. Random delays between posts to avoid detection.

**Tech Stack:** Vanilla JavaScript (ES6+), browser APIs (localStorage, DOM), no external dependencies.

---

## Task 1: Create Script Skeleton with Config

**Files:**
- Create: `headless/linkedin-saver.js`

**Step 1: Create the headless directory and script file**

```javascript
// linkedin-saver.js
// Paste this entire script into browser console on linkedin.com/my-items/saved-posts/

(function() {
  'use strict';

  // ============================================
  // CONFIG
  // ============================================
  const CONFIG = {
    DELAY_MIN: 8000,
    DELAY_MAX: 15000,
    POSTS_PER_SESSION: 250,
    STORAGE_KEY: 'linkedin_post_saver',
    VERSION: '1.0.0'
  };

  // Engagement bait patterns - skip comments for these
  const ENGAGEMENT_BAIT_PATTERNS = [
    /comment.{0,20}(to get|below|and i'll send|for access|to receive)/i,
    /drop a.{0,10}(comment|emoji|yes)/i,
    /dm me|send me a dm/i,
    /reply with/i,
    /type.{0,10}(yes|interested|send)/i,
    /want (this|it)\??/i,
  ];

  // ============================================
  // STATE
  // ============================================
  let state = {
    capturedPostIds: new Set(),
    posts: [],
    isRunning: false,
    currentIndex: 0,
    sessionCount: 0
  };

  // ============================================
  // UTILITY FUNCTIONS
  // ============================================
  function log(message) {
    console.log(`[LinkedIn Saver] ${message}`);
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function randomDelay() {
    return Math.floor(Math.random() * (CONFIG.DELAY_MAX - CONFIG.DELAY_MIN)) + CONFIG.DELAY_MIN;
  }

  function isEngagementBait(content) {
    if (!content) return false;
    return ENGAGEMENT_BAIT_PATTERNS.some(pattern => pattern.test(content));
  }

  // ============================================
  // EXPORTS (attach to window for console access)
  // ============================================
  window.LinkedInSaver = {
    start: () => log('startCapture not yet implemented'),
    stop: () => log('stopCapture not yet implemented'),
    progress: () => log('getProgress not yet implemented'),
    reset: () => log('resetProgress not yet implemented'),
    download: () => log('downloadPosts not yet implemented'),
    version: CONFIG.VERSION
  };

  log(`Loaded v${CONFIG.VERSION}. Commands: LinkedInSaver.start(), .stop(), .progress(), .reset(), .download()`);

})();
```

**Step 2: Verify script loads without errors**

1. Open Chrome, go to linkedin.com/my-items/saved-posts/
2. Open DevTools (Cmd+Option+J)
3. Paste script, press Enter
4. Expected: `[LinkedIn Saver] Loaded v1.0.0. Commands: ...`

**Step 3: Commit**

```bash
mkdir -p headless
# (save file)
git add headless/linkedin-saver.js
git commit -m "feat: add console script skeleton with config"
```

---

## Task 2: Implement State Persistence (localStorage)

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add saveState and loadState functions**

Add after the utility functions section:

```javascript
  // ============================================
  // STATE PERSISTENCE
  // ============================================
  function saveState() {
    const serializable = {
      capturedPostIds: Array.from(state.capturedPostIds),
      posts: state.posts,
      currentIndex: state.currentIndex,
      lastActivity: new Date().toISOString()
    };
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(serializable));
    log(`State saved: ${state.posts.length} posts captured`);
  }

  function loadState() {
    const saved = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        state.capturedPostIds = new Set(parsed.capturedPostIds || []);
        state.posts = parsed.posts || [];
        state.currentIndex = parsed.currentIndex || 0;
        log(`Loaded previous state: ${state.posts.length} posts, last active ${parsed.lastActivity}`);
        return true;
      } catch (e) {
        log('Failed to parse saved state, starting fresh');
        return false;
      }
    }
    log('No previous state found, starting fresh');
    return false;
  }

  function resetState() {
    state = {
      capturedPostIds: new Set(),
      posts: [],
      isRunning: false,
      currentIndex: 0,
      sessionCount: 0
    };
    localStorage.removeItem(CONFIG.STORAGE_KEY);
    log('State reset');
  }
```

**Step 2: Update exports to use these functions**

Replace the exports section:

```javascript
  // ============================================
  // EXPORTS
  // ============================================
  window.LinkedInSaver = {
    start: () => log('startCapture not yet implemented'),
    stop: () => log('stopCapture not yet implemented'),
    progress: () => {
      log(`Captured: ${state.posts.length} posts`);
      log(`Post IDs tracked: ${state.capturedPostIds.size}`);
      return { captured: state.posts.length, tracked: state.capturedPostIds.size };
    },
    reset: resetState,
    download: () => log('downloadPosts not yet implemented'),
    version: CONFIG.VERSION
  };

  // Load state on init
  loadState();
```

**Step 3: Test persistence**

1. Paste updated script in console
2. Run `LinkedInSaver.progress()` → should show 0 posts
3. Manually add test: `state.posts.push({id: 'test'}); state.capturedPostIds.add('test'); saveState();`
4. Refresh page, paste script again
5. Run `LinkedInSaver.progress()` → should show 1 post
6. Run `LinkedInSaver.reset()` then `LinkedInSaver.progress()` → should show 0

**Step 4: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add localStorage state persistence with resumption"
```

---

## Task 3: Implement Post Extractor

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add the extractor module**

Add after state persistence section. This is adapted from the existing `content/extractor.js`:

```javascript
  // ============================================
  // EXTRACTOR
  // ============================================
  const Extractor = {
    extractPost(skipComments = false) {
      const content = this.extractContent();
      const shouldSkipComments = skipComments || isEngagementBait(content);

      const post = {
        url: window.location.href,
        id: this.getPostId(),
        capturedAt: new Date().toISOString(),
        author: this.extractAuthor(),
        content: content,
        postedDate: this.extractDate(),
        engagement: this.extractEngagement(),
        sharedArticle: this.extractSharedArticle(),
        media: this.extractMedia(),
        comments: shouldSkipComments ? [] : this.extractComments(),
        commentsSkipped: shouldSkipComments,
        engagementBaitDetected: isEngagementBait(content)
      };

      return post;
    },

    getPostId() {
      const url = window.location.href;
      const postsMatch = url.match(/\/posts\/([^/?]+)/);
      if (postsMatch) return postsMatch[1];

      const activityMatch = url.match(/activity[:%3A](\d+)/);
      if (activityMatch) return activityMatch[1];

      const urnElement = document.querySelector('[data-urn*="activity"]');
      if (urnElement) {
        const urn = urnElement.getAttribute('data-urn');
        const match = urn.match(/activity:(\d+)/);
        if (match) return match[1];
      }

      return Date.now().toString();
    },

    extractAuthor() {
      const author = { name: null, headline: null, profileUrl: null };

      const controlMenu = document.querySelector('[aria-label^="Open control menu for post by"]');
      if (controlMenu) {
        const label = controlMenu.getAttribute('aria-label');
        const match = label.match(/Open control menu for post by (.+)/);
        if (match) author.name = match[1].trim();
      }

      if (!author.name || !author.headline) {
        const viewLinks = document.querySelectorAll('[aria-label^="View:"]');
        for (const elem of viewLinks) {
          if (elem.closest('[data-id*="comment"]')) continue;
          const label = elem.getAttribute('aria-label');
          const match = label.match(/View:\s*([^•]+?)(?:\s*Premium)?\s*•\s*(?:Following\s*|1st\s*|2nd\s*|3rd\s*)?(.+)/);
          if (match) {
            if (!author.name) author.name = match[1].trim();
            author.headline = match[2].trim();
            const href = elem.getAttribute('href');
            if (href && href.includes('/in/')) {
              author.profileUrl = href.startsWith('http') ? href.split('?')[0] : 'https://www.linkedin.com' + href.split('?')[0];
            }
            break;
          }
        }
      }

      return author;
    },

    extractContent() {
      const selectors = ['.feed-shared-update-v2__description', '.feed-shared-text', '.update-components-text'];
      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector);
        for (const elem of elements) {
          if (elem.closest('[data-id*="comment"]')) continue;
          if (elem.closest('.comments-comment-item')) continue;
          const text = elem.innerText?.trim();
          if (text && text.length > 20) return text;
        }
      }
      return null;
    },

    extractDate() {
      const timeElem = document.querySelector('time');
      if (timeElem) {
        const datetime = timeElem.getAttribute('datetime');
        if (datetime) return datetime;
        const text = timeElem.innerText?.trim();
        if (text) return text;
      }
      return null;
    },

    extractEngagement() {
      const engagement = { reactions: 0, comments: 0, reposts: 0 };
      const allElements = document.querySelectorAll('[aria-label]');
      for (const elem of allElements) {
        const label = elem.getAttribute('aria-label') || '';
        const reactionsMatch = label.match(/^(\d[\d,]*)\s*reactions?$/i);
        if (reactionsMatch) engagement.reactions = parseInt(reactionsMatch[1].replace(/,/g, ''));
        const commentsMatch = label.match(/^(\d[\d,]*)\s*comments?/i);
        if (commentsMatch) engagement.comments = parseInt(commentsMatch[1].replace(/,/g, ''));
        const repostsMatch = label.match(/^(\d[\d,]*)\s*reposts?/i);
        if (repostsMatch) engagement.reposts = parseInt(repostsMatch[1].replace(/,/g, ''));
      }
      return engagement;
    },

    extractSharedArticle() {
      const articleElem = document.querySelector('[aria-label^="Open article:"]');
      if (!articleElem) return null;
      const label = articleElem.getAttribute('aria-label');
      const href = articleElem.getAttribute('href');
      const match = label.match(/Open article:\s*(.+?)(?:\s+by\s+([^,]+))?(?:,\s*graphic)?$/);
      if (match) {
        return { title: match[1].trim(), domain: match[2]?.trim() || null, url: href || null };
      }
      return null;
    },

    extractMedia() {
      const media = [];
      const seenUrls = new Set();

      const images = document.querySelectorAll('img[src*="feedshare-shrink"], img[src*="dms/image"]');
      for (const img of images) {
        const src = img.getAttribute('src');
        if (!src || src.includes('profile-displayphoto') || seenUrls.has(src)) continue;
        seenUrls.add(src);
        media.push({ type: 'image', url: src, alt: img.getAttribute('alt') || null });
      }

      const videoSources = document.querySelectorAll('video source');
      for (const source of videoSources) {
        const src = source.getAttribute('src');
        if (src && !seenUrls.has(src)) {
          seenUrls.add(src);
          media.push({ type: 'video', url: src });
        }
      }

      return media;
    },

    extractComments() {
      const comments = [];
      const commentElements = document.querySelectorAll('[data-id*="urn:li:comment"]');

      for (const elem of commentElements) {
        const comment = { id: elem.getAttribute('data-id'), author: null, authorHeadline: null, content: null, reactions: 0 };

        const authorLink = elem.querySelector('[aria-label^="View:"]');
        if (authorLink) {
          const label = authorLink.getAttribute('aria-label');
          const match = label.match(/View:\s*([^•]+?)(?:\s*Premium)?\s*•\s*(?:\d+(?:st|nd|rd|th)\s*)?(.+)/);
          if (match) {
            comment.author = match[1].trim();
            comment.authorHeadline = match[2].trim();
          }
        }

        const contentDiv = elem.querySelector('.update-components-text');
        if (contentDiv) comment.content = contentDiv.innerText?.trim();

        const reactionsElem = elem.querySelector('[aria-label*="Reaction"][aria-label*="comment"]');
        if (reactionsElem) {
          const match = reactionsElem.getAttribute('aria-label').match(/(\d+)\s*Reaction/i);
          if (match) comment.reactions = parseInt(match[1]);
        }

        if (comment.author || comment.content) comments.push(comment);
      }

      return comments;
    }
  };
```

**Step 2: Test extractor on a post page**

1. Go to any LinkedIn post directly (not the saved posts list)
2. Paste script
3. Run `Extractor.extractPost()` in console
4. Should return object with author, content, engagement, etc.

**Step 3: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add post extractor adapted from extension"
```

---

## Task 4: Implement Saved Posts Scanner

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add scanner functions**

Add after the Extractor module:

```javascript
  // ============================================
  // SAVED POSTS SCANNER
  // ============================================
  const Scanner = {
    getSavedPostLinks() {
      // Find all saved post links on the saved posts page
      const links = document.querySelectorAll('a[href*="/feed/update/"], a[href*="/posts/"]');
      const postLinks = [];
      const seenUrls = new Set();

      for (const link of links) {
        const href = link.getAttribute('href');
        if (!href) continue;

        // Build full URL
        const fullUrl = href.startsWith('http') ? href : 'https://www.linkedin.com' + href;

        // Skip duplicates and non-post links
        if (seenUrls.has(fullUrl)) continue;
        if (!fullUrl.includes('/feed/update/') && !fullUrl.includes('/posts/')) continue;

        seenUrls.add(fullUrl);

        // Extract post ID
        const activityMatch = fullUrl.match(/activity[:%3A](\d+)/);
        const postsMatch = fullUrl.match(/\/posts\/([^/?]+)/);
        const postId = activityMatch?.[1] || postsMatch?.[1] || null;

        if (postId) {
          postLinks.push({ url: fullUrl, id: postId });
        }
      }

      return postLinks;
    },

    async scrollToLoadMore(maxScrolls = 50) {
      log('Scrolling to load all saved posts...');
      let lastHeight = 0;
      let scrollCount = 0;

      while (scrollCount < maxScrolls) {
        window.scrollTo(0, document.body.scrollHeight);
        await sleep(1500);

        const newHeight = document.body.scrollHeight;
        if (newHeight === lastHeight) {
          // Try one more time
          await sleep(2000);
          window.scrollTo(0, document.body.scrollHeight);
          await sleep(1500);
          if (document.body.scrollHeight === newHeight) {
            break;
          }
        }

        lastHeight = newHeight;
        scrollCount++;

        if (scrollCount % 10 === 0) {
          log(`Scrolled ${scrollCount} times, found ${this.getSavedPostLinks().length} posts so far...`);
        }
      }

      const allPosts = this.getSavedPostLinks();
      log(`Finished scrolling. Found ${allPosts.length} total saved posts.`);
      return allPosts;
    },

    getUncapturedPosts(allPosts) {
      return allPosts.filter(post => !state.capturedPostIds.has(post.id));
    }
  };
```

**Step 2: Test scanner on saved posts page**

1. Go to linkedin.com/my-items/saved-posts/
2. Paste script
3. Run `Scanner.getSavedPostLinks()`
4. Should return array of {url, id} objects
5. Run `await Scanner.scrollToLoadMore(5)` (limited scrolls for test)
6. Run `Scanner.getSavedPostLinks()` again - should have more posts

**Step 3: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add saved posts scanner with infinite scroll"
```

---

## Task 5: Implement Controller (Main Loop)

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add the controller module**

Add after Scanner:

```javascript
  // ============================================
  // CONTROLLER
  // ============================================
  const Controller = {
    savedPostsUrl: 'https://www.linkedin.com/my-items/saved-posts/',
    postsToProcess: [],

    async start() {
      if (state.isRunning) {
        log('Already running!');
        return;
      }

      // Verify we're on the saved posts page
      if (!window.location.href.includes('/my-items/saved-posts')) {
        log('ERROR: Please navigate to linkedin.com/my-items/saved-posts/ first');
        return;
      }

      state.isRunning = true;
      state.sessionCount = 0;
      log('Starting capture...');

      // Scroll to load all posts
      const allPosts = await Scanner.scrollToLoadMore();

      // Filter out already captured
      this.postsToProcess = Scanner.getUncapturedPosts(allPosts);
      log(`Found ${this.postsToProcess.length} uncaptured posts (${state.capturedPostIds.size} already captured)`);

      if (this.postsToProcess.length === 0) {
        log('All posts already captured!');
        state.isRunning = false;
        return;
      }

      // Start processing
      await this.processNextPost();
    },

    async processNextPost() {
      if (!state.isRunning) {
        log('Stopped.');
        return;
      }

      if (state.sessionCount >= CONFIG.POSTS_PER_SESSION) {
        log(`Session limit reached (${CONFIG.POSTS_PER_SESSION} posts). Run LinkedInSaver.start() again to continue.`);
        state.isRunning = false;
        saveState();
        return;
      }

      if (this.postsToProcess.length === 0) {
        log('All posts captured!');
        state.isRunning = false;
        saveState();
        return;
      }

      const post = this.postsToProcess.shift();
      state.sessionCount++;

      log(`Processing ${state.sessionCount}/${Math.min(this.postsToProcess.length + state.sessionCount, CONFIG.POSTS_PER_SESSION)}: ${post.id}`);

      // Navigate to the post
      window.location.href = post.url;
    },

    async captureCurrentPost() {
      // Wait for page to load
      await sleep(2000);

      // Check if we're on a post page
      const url = window.location.href;
      if (!url.includes('/feed/update/') && !url.includes('/posts/')) {
        log('Not on a post page, returning to saved posts...');
        window.location.href = this.savedPostsUrl;
        return;
      }

      try {
        // Extract the post
        const postData = Extractor.extractPost();

        if (postData.content || postData.author.name) {
          state.posts.push(postData);
          state.capturedPostIds.add(postData.id);

          const commentInfo = postData.commentsSkipped
            ? 'comments skipped - engagement bait'
            : `${postData.comments.length} comments`;
          log(`✓ Captured: "${postData.content?.substring(0, 50)}..." (${commentInfo})`);
        } else {
          log(`⚠ Could not extract post content, skipping`);
        }

        saveState();

      } catch (e) {
        log(`✗ Error extracting post: ${e.message}`);
      }

      // Random delay before next post
      const delay = randomDelay();
      log(`Waiting ${(delay/1000).toFixed(1)}s...`);
      await sleep(delay);

      // Return to saved posts and continue
      window.location.href = this.savedPostsUrl;
    },

    stop() {
      state.isRunning = false;
      saveState();
      log('Stopping after current post...');
    }
  };
```

**Step 2: Add page load handler for resumption**

Add before the exports section:

```javascript
  // ============================================
  // PAGE LOAD HANDLER
  // ============================================
  function onPageLoad() {
    const url = window.location.href;

    // If we're on a post page and were running, capture it
    if (state.isRunning && (url.includes('/feed/update/') || url.includes('/posts/'))) {
      log('Resuming capture on post page...');
      Controller.captureCurrentPost();
    }
    // If we're on saved posts page and were running, continue to next post
    else if (state.isRunning && url.includes('/my-items/saved-posts')) {
      log('Back on saved posts, continuing...');
      setTimeout(() => Controller.processNextPost(), 2000);
    }
  }

  // Check if we should auto-resume
  if (state.isRunning) {
    onPageLoad();
  }
```

**Step 3: Update exports**

```javascript
  window.LinkedInSaver = {
    start: () => Controller.start(),
    stop: () => Controller.stop(),
    progress: () => {
      const info = {
        captured: state.posts.length,
        tracked: state.capturedPostIds.size,
        isRunning: state.isRunning,
        sessionCount: state.sessionCount
      };
      log(`Captured: ${info.captured} | Running: ${info.isRunning} | This session: ${info.sessionCount}`);
      return info;
    },
    reset: resetState,
    download: () => log('downloadPosts not yet implemented'),
    version: CONFIG.VERSION
  };
```

**Step 4: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add controller with main capture loop"
```

---

## Task 6: Implement Download Function

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add download function**

Add after the Controller module:

```javascript
  // ============================================
  // EXPORT
  // ============================================
  function downloadPosts() {
    if (state.posts.length === 0) {
      log('No posts to download');
      return;
    }

    const data = {
      exportedAt: new Date().toISOString(),
      version: CONFIG.VERSION,
      totalPosts: state.posts.length,
      posts: state.posts
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin-saved-posts-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    log(`Downloaded ${state.posts.length} posts`);
  }
```

**Step 2: Update exports**

Update the download export:

```javascript
    download: downloadPosts,
```

**Step 3: Test download**

1. Paste script, add a test post to state manually:
   ```javascript
   state.posts.push({id: 'test', content: 'Test post', author: {name: 'Test'}});
   ```
2. Run `LinkedInSaver.download()`
3. Should download a JSON file

**Step 4: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add JSON download export"
```

---

## Task 7: Add Progress Display and Polish

**Files:**
- Modify: `headless/linkedin-saver.js`

**Step 1: Add visual progress indicator**

Add function after downloadPosts:

```javascript
  function showProgressOverlay() {
    // Remove existing overlay if any
    const existing = document.getElementById('li-saver-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'li-saver-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 10px;
      right: 10px;
      background: #1a1a2e;
      color: #eee;
      padding: 15px 20px;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 14px;
      z-index: 999999;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      min-width: 200px;
    `;

    overlay.innerHTML = `
      <div style="font-weight: bold; margin-bottom: 8px;">LinkedIn Saver</div>
      <div id="li-saver-status">Initializing...</div>
      <div style="margin-top: 8px; font-size: 12px; color: #888;">
        Captured: <span id="li-saver-count">0</span>
      </div>
    `;

    document.body.appendChild(overlay);
  }

  function updateOverlay(status) {
    const statusEl = document.getElementById('li-saver-status');
    const countEl = document.getElementById('li-saver-count');
    if (statusEl) statusEl.textContent = status;
    if (countEl) countEl.textContent = state.posts.length;
  }

  function hideOverlay() {
    const overlay = document.getElementById('li-saver-overlay');
    if (overlay) overlay.remove();
  }
```

**Step 2: Update Controller to use overlay**

In `Controller.start()`, add after `log('Starting capture...')`:
```javascript
      showProgressOverlay();
      updateOverlay('Scanning saved posts...');
```

In `Controller.processNextPost()`, add before navigating:
```javascript
      updateOverlay(`Processing ${state.sessionCount}/${CONFIG.POSTS_PER_SESSION}...`);
```

In `Controller.captureCurrentPost()`, add after successful capture:
```javascript
          updateOverlay(`Captured ${state.posts.length} posts`);
```

In `Controller.stop()`, add:
```javascript
      hideOverlay();
```

**Step 3: Commit**

```bash
git add headless/linkedin-saver.js
git commit -m "feat: add visual progress overlay"
```

---

## Task 8: Final Testing and Documentation

**Files:**
- Modify: `headless/linkedin-saver.js`
- Modify: `README.md`

**Step 1: Add usage instructions to script header**

Update the script header comment:

```javascript
// linkedin-saver.js v1.0.0
// Headless console script for capturing saved LinkedIn posts
//
// USAGE:
// 1. Go to linkedin.com/my-items/saved-posts/
// 2. Open DevTools (Cmd+Option+J on Mac, Ctrl+Shift+J on Windows)
// 3. Paste this entire script and press Enter
// 4. Run: LinkedInSaver.start()
// 5. Let it run (can use other tabs, don't close this one)
// 6. Run: LinkedInSaver.download() to export JSON
//
// COMMANDS:
// - LinkedInSaver.start()    - Begin/resume capture
// - LinkedInSaver.stop()     - Pause after current post
// - LinkedInSaver.progress() - Show capture stats
// - LinkedInSaver.download() - Export captured posts as JSON
// - LinkedInSaver.reset()    - Clear all data and start fresh
```

**Step 2: Update main README.md**

Add new section to README.md:

```markdown
## Headless Console Script

For bulk capturing saved posts without using the extension UI.

### Usage

1. Go to [linkedin.com/my-items/saved-posts/](https://www.linkedin.com/my-items/saved-posts/)
2. Open DevTools Console (Cmd+Option+J)
3. Copy/paste contents of `headless/linkedin-saver.js`
4. Run `LinkedInSaver.start()`
5. Let it run - captures ~250 posts per session with human-like delays
6. Run `LinkedInSaver.download()` to export

### Features

- **Resumption**: Automatically picks up where you left off
- **Detection avoidance**: Random 8-15s delays, session limits
- **Smart comment skipping**: Detects engagement bait posts ("comment to get X")
- **Progress overlay**: Visual indicator in corner of page

### Commands

| Command | Description |
|---------|-------------|
| `LinkedInSaver.start()` | Begin or resume capture |
| `LinkedInSaver.stop()` | Pause gracefully |
| `LinkedInSaver.progress()` | Show stats |
| `LinkedInSaver.download()` | Export as JSON |
| `LinkedInSaver.reset()` | Clear all data |
```

**Step 3: Full integration test**

1. Go to saved posts page
2. Paste script
3. Run `LinkedInSaver.start()`
4. Let it capture 3-5 posts
5. Run `LinkedInSaver.stop()`
6. Refresh page, paste script again
7. Run `LinkedInSaver.start()` - should skip already captured posts
8. Run `LinkedInSaver.download()` - verify JSON has all posts

**Step 4: Commit**

```bash
git add headless/linkedin-saver.js README.md
git commit -m "docs: add usage instructions and update README"
```

---

## Summary

**Total tasks:** 8
**Files created:** 1 (`headless/linkedin-saver.js`)
**Files modified:** 1 (`README.md`)

**After completion:**
- Single ~300 line JavaScript file
- Paste-and-run in browser console
- localStorage-based resumption
- Engagement bait detection
- JSON export
- Visual progress overlay
