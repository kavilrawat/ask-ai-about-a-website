# Ask AI about a website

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
