# Ask AI about a website

[![Chrome Web Store users](https://img.shields.io/chrome-web-store/users/ephfagfgbdpcgblddhdknpbefgljgjld?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/ask-ai-about-a-website/ephfagfgbdpcgblddhdknpbefgljgjld) [![Chrome Web Store rating](https://img.shields.io/chrome-web-store/rating/ephfagfgbdpcgblddhdknpbefgljgjld?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/ask-ai-about-a-website/ephfagfgbdpcgblddhdknpbefgljgjld)

**[⬇ Install from the Chrome Web Store](https://chromewebstore.google.com/detail/ask-ai-about-a-website/ephfagfgbdpcgblddhdknpbefgljgjld)**

<!-- TODO: screenshot -->

Ask questions about the webpage you are reading from a Chrome side panel.

## Use it

1. Open a webpage.
2. Click the extension icon or use the extension shortcut.
3. Open the side panel and ask a question about the current page.

The extension sends the page content and your question to Pollinations.AI. No personal API key is required by the extension, but you should review the service's terms and privacy policy before using it with sensitive pages.

## Install from source

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.

For development tooling, run `npm install` and `npm run dev`.

## Package for Chrome

Run `bash package-extension.sh` from this directory. The generated ZIP has `manifest.json` at its root and can be uploaded to the Chrome Web Store developer dashboard.

## License

MIT © Kavil Rawat

---

_Built with [Claude Code](https://claude.com/claude-code)._
