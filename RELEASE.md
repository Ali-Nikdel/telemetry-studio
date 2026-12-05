# First public release

The source archive is a standalone staging copy. It excludes the WordPress project, local settings, accounts, API tokens, application binaries and provider snapshots. A separately built local review package may include the current OpenF1 catalog seed for faster startup.

1. Select the application-code license and confirm the copyright holder. MIT is proposed for a permissive first release. Add the approved license as LICENSE at the repository root. Keep the third-party notices and the HOTLAP branding notice.
2. Extract the source archive into a new repository. Review the initial file list and verify the app from source. Initialize and push to the GitHub repository selected by the owner.
3. Before uploading Windows binaries, review third-party redistribution, include the required Qt/PySide6 and other notices and corresponding source or source offer where required, and build from the exact published source tag.
4. Publish compiled packages and their SHA-256 file from GitHub Releases. Keep logs, credentials and provider snapshots out of the repository and release assets.

[GitHub licensing guide](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) · [Qt LGPL guidance](https://doc.qt.io/qtforpython-6/overviews/qtdoc-lgpl.html)
