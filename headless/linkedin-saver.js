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
