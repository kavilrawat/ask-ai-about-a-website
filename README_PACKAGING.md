Packaging instructions

To create a zip suitable for uploading to the Chrome Developer Dashboard (manifest.json must be at the root):

From inside the extension folder run:

bash package-extension.sh

This creates `../ask-ai-about-a-website.zip` with `manifest.json` at the archive root.

If you prefer a one-liner:

zip -r ../ask-ai-about-a-website.zip . -x "*/.DS_Store" -x "*.git*"

Important: do not zip the parent folder that contains the extension files. The zip must contain `manifest.json` at its top level.
