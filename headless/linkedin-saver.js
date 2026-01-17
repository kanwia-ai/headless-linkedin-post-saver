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
  // EXPORTS (attach to window for console access)
  // ============================================
  window.LinkedInSaver = {
    start: () => log('startCapture not yet implemented'),
    stop: () => log('stopCapture not yet implemented'),
    progress: () => {
      log(`Captured: ${state.posts.length} posts`);
      log(`Unique IDs: ${state.capturedPostIds.size}`);
      return { posts: state.posts.length, ids: state.capturedPostIds.size };
    },
    reset: resetState,
    download: () => log('downloadPosts not yet implemented'),
    version: CONFIG.VERSION
  };

  log(`Loaded v${CONFIG.VERSION}. Commands: LinkedInSaver.start(), .stop(), .progress(), .reset(), .download()`);

})();
