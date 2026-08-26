# PDF split lines

Browser app: open a PDF, click to place cut lines, preview the split, delete leftover pages, download.

Do not open `index.html` in File Explorer. This app uses JavaScript modules and a PDF worker, which browsers block on `file://` URLs.

## Run on your computer

In a terminal, from this folder:

```bash
npm install
npm run dev
```

Then open the address Vite prints, usually `http://localhost:5173/`.

To test the production build locally:

```bash
npm run build
npm run preview
```

## Put it on GitHub Pages (`username.github.io`)

1. Create a GitHub repository (for example `pdf-split-lines`).
2. In this project folder, commit and push (replace `YOUR_USER` and the repo name):

```bash
git add .
git commit -m "Add PDF split lines app"
git branch -M main
git remote add origin https://github.com/YOUR_USER/pdf-split-lines.git
git push -u origin main
```

3. On GitHub: **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **GitHub Actions**.
5. Wait for the **Deploy to GitHub Pages** workflow (Actions tab) to finish.

The site URL will be:

`https://YOUR_USER.github.io/pdf-split-lines/`

If the repository itself is named `YOUR_USER.github.io`, the app is served at `https://YOUR_USER.github.io/`.

The first push after you enable Actions as the Pages source deploys automatically. Later pushes to `main` (or `master`) update the site.
