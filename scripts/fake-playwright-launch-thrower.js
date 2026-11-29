/** Fake Playwright module: loads fine, but chromium.launch always throws (deterministic degradation test). */
module.exports = {
  chromium: {
    launch: async () => { throw new Error("simulated launch failure"); },
  },
};
