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
    MAX_AGE_MONTHS: 12,  // Stop capturing posts older than this
    VERSION: '1.0.2'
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

  function isPostTooOld(dateStr) {
    if (!dateStr) return false;  // If no date, don't skip

    // Parse relative dates like "1y", "2mo", "3w", "4d", "5h"
    const match = dateStr.match(/^(\d+)(y|mo|w|d|h|m|s)/i);
    if (!match) {
      // Try parsing as ISO date
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) {
        const monthsAgo = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24 * 30);
        return monthsAgo > CONFIG.MAX_AGE_MONTHS;
      }
      return false;
    }

    const value = parseInt(match[1]);
    const unit = match[2].toLowerCase();

    let months = 0;
    switch (unit) {
      case 'y': months = value * 12; break;
      case 'mo': months = value; break;
      case 'w': months = value / 4; break;
      case 'd': months = value / 30; break;
      default: months = 0;  // hours, minutes, seconds are recent
    }

    return months > CONFIG.MAX_AGE_MONTHS;
  }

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

  // Load state on initialization
  loadState();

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

  // ============================================
  // SAVED POSTS SCANNER
  // ============================================
  const Scanner = {
    getSavedPostLinks() {
      const links = document.querySelectorAll('a[href*="/feed/update/"], a[href*="/posts/"]');
      const postLinks = [];
      const seenUrls = new Set();

      for (const link of links) {
        const href = link.getAttribute('href');
        if (!href) continue;

        const fullUrl = href.startsWith('http') ? href : 'https://www.linkedin.com' + href;

        if (seenUrls.has(fullUrl)) continue;
        if (!fullUrl.includes('/feed/update/') && !fullUrl.includes('/posts/')) continue;

        seenUrls.add(fullUrl);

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

  // ============================================
  // CONTROLLER
  // ============================================
  const Controller = {
    postsToProcess: [],
    postWindow: null,

    async start() {
      if (state.isRunning) {
        log('Already running!');
        return;
      }

      if (!window.location.href.includes('/my-items/saved-posts')) {
        log('ERROR: Please navigate to linkedin.com/my-items/saved-posts/ first');
        return;
      }

      state.isRunning = true;
      state.sessionCount = 0;
      log('Starting capture...');
      showProgressOverlay();
      updateOverlay('Scanning saved posts...');

      const allPosts = await Scanner.scrollToLoadMore();

      this.postsToProcess = Scanner.getUncapturedPosts(allPosts);
      log(`Found ${this.postsToProcess.length} uncaptured posts (${state.capturedPostIds.size} already captured)`);
      updateOverlay(`Found ${this.postsToProcess.length} posts to capture`);

      if (this.postsToProcess.length === 0) {
        log('All posts already captured!');
        state.isRunning = false;
        updateOverlay('All posts already captured!');
        setTimeout(hideOverlay, 3000);
        return;
      }

      await this.processNextPost();
    },

    async processNextPost() {
      if (!state.isRunning) {
        log('Stopped.');
        hideOverlay();
        return;
      }

      if (state.sessionCount >= CONFIG.POSTS_PER_SESSION) {
        log(`Session limit reached (${CONFIG.POSTS_PER_SESSION} posts). Run LinkedInSaver.start() again to continue.`);
        state.isRunning = false;
        saveState();
        updateOverlay('Session limit reached. Run start() to continue.');
        return;
      }

      if (this.postsToProcess.length === 0) {
        log('All posts captured!');
        state.isRunning = false;
        saveState();
        updateOverlay('All posts captured!');
        setTimeout(hideOverlay, 3000);
        return;
      }

      const post = this.postsToProcess.shift();
      state.sessionCount++;

      const progressText = `Processing ${state.sessionCount}/${Math.min(this.postsToProcess.length + state.sessionCount, CONFIG.POSTS_PER_SESSION)}`;
      log(`${progressText}: ${post.id}`);
      updateOverlay(progressText);

      // Open post in new tab
      this.postWindow = window.open(post.url, '_blank');

      // Wait for page to load and extract
      await this.waitAndExtract(post);
    },

    async waitAndExtract(post) {
      updateOverlay('Waiting for post to load...');
      await sleep(4000);  // Wait for page load

      try {
        // Try to extract from the popup window
        const postDoc = this.postWindow.document;
        const postData = this.extractFromWindow(this.postWindow, post);

        // Check if post is too old
        if (isPostTooOld(postData.postedDate)) {
          log(`Post is older than ${CONFIG.MAX_AGE_MONTHS} months (${postData.postedDate}). Stopping capture.`);
          updateOverlay(`Reached ${CONFIG.MAX_AGE_MONTHS}-month limit. Done!`);
          state.isRunning = false;
          this.postWindow.close();
          saveState();
          setTimeout(hideOverlay, 5000);
          return;
        }

        if (postData.content || postData.author.name) {
          state.posts.push(postData);
          state.capturedPostIds.add(postData.id);

          const commentInfo = postData.commentsSkipped
            ? 'comments skipped - engagement bait'
            : `${postData.comments.length} comments`;
          log(`✓ Captured: "${postData.content?.substring(0, 50)}..." (${commentInfo})`);
          updateOverlay(`Captured ${state.posts.length} posts`);
        } else {
          log(`⚠ Could not extract post content, skipping`);
          updateOverlay('Could not extract, skipping...');
        }

        saveState();

      } catch (e) {
        log(`✗ Error: ${e.message} - This is normal, continuing...`);
        // Mark as captured to avoid retry loop
        state.capturedPostIds.add(post.id);
        saveState();
      }

      // Close the tab
      try {
        this.postWindow.close();
      } catch (e) {
        log('Could not close tab automatically');
      }

      // Random delay before next post
      const delay = randomDelay();
      log(`Waiting ${(delay/1000).toFixed(1)}s...`);
      updateOverlay(`Waiting ${(delay/1000).toFixed(0)}s...`);
      await sleep(delay);

      // Process next post
      await this.processNextPost();
    },

    extractFromWindow(win, post) {
      const doc = win.document;

      // Extract content
      let content = null;
      const contentSelectors = ['.feed-shared-update-v2__description', '.feed-shared-text', '.update-components-text'];
      for (const selector of contentSelectors) {
        const elem = doc.querySelector(selector);
        if (elem && !elem.closest('[data-id*="comment"]')) {
          const text = elem.innerText?.trim();
          if (text && text.length > 20) {
            content = text;
            break;
          }
        }
      }

      // Extract author
      const author = { name: null, headline: null, profileUrl: null };
      const controlMenu = doc.querySelector('[aria-label^="Open control menu for post by"]');
      if (controlMenu) {
        const match = controlMenu.getAttribute('aria-label').match(/Open control menu for post by (.+)/);
        if (match) author.name = match[1].trim();
      }

      // Extract date
      let postedDate = null;
      const timeElem = doc.querySelector('time');
      if (timeElem) {
        postedDate = timeElem.getAttribute('datetime') || timeElem.innerText?.trim();
      }

      // Extract engagement
      const engagement = { reactions: 0, comments: 0, reposts: 0 };
      const allLabels = doc.querySelectorAll('[aria-label]');
      for (const elem of allLabels) {
        const label = elem.getAttribute('aria-label') || '';
        const reactionsMatch = label.match(/^(\d[\d,]*)\s*reactions?$/i);
        if (reactionsMatch) engagement.reactions = parseInt(reactionsMatch[1].replace(/,/g, ''));
        const commentsMatch = label.match(/^(\d[\d,]*)\s*comments?/i);
        if (commentsMatch) engagement.comments = parseInt(commentsMatch[1].replace(/,/g, ''));
        const repostsMatch = label.match(/^(\d[\d,]*)\s*reposts?/i);
        if (repostsMatch) engagement.reposts = parseInt(repostsMatch[1].replace(/,/g, ''));
      }

      const shouldSkipComments = isEngagementBait(content);

      return {
        url: post.url,
        id: post.id,
        capturedAt: new Date().toISOString(),
        author: author,
        content: content,
        postedDate: postedDate,
        engagement: engagement,
        sharedArticle: null,
        media: [],
        comments: [],  // Skip comments in tab mode for simplicity
        commentsSkipped: true,
        engagementBaitDetected: shouldSkipComments
      };
    },

    stop() {
      state.isRunning = false;
      saveState();
      log('Stopping...');
      if (this.postWindow) {
        try { this.postWindow.close(); } catch(e) {}
      }
      hideOverlay();
    }
  };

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

  // ============================================
  // PROGRESS OVERLAY
  // ============================================
  function showProgressOverlay() {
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

  // ============================================
  // EXPORTS (attach to window for console access)
  // ============================================
  window.LinkedInSaver = {
    start: () => Controller.start(),
    stop: () => Controller.stop(),
    progress: () => {
      log(`Captured: ${state.posts.length} posts`);
      log(`Unique IDs: ${state.capturedPostIds.size}`);
      log(`Running: ${state.isRunning}`);
      return { posts: state.posts.length, ids: state.capturedPostIds.size, running: state.isRunning };
    },
    reset: resetState,
    download: downloadPosts,
    version: CONFIG.VERSION
  };

  log(`Loaded v${CONFIG.VERSION}. Commands: LinkedInSaver.start(), .stop(), .progress(), .reset(), .download()`);

})();
