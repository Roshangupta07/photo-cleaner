# Photo Cleaner

A simple browser-based tool to find duplicate and similar photos in a folder.

## Features

- **Exact duplicates:** compares SHA-256 file hashes.
- **Similar photos:** compares 64-bit difference hashes to find visually similar images.
- **Folder scanning:** scans images in the selected folder and its subfolders.
- **Review before deleting:** select individual files or quickly select the extra copies in a group.
- **Private:** photos are processed locally in your browser and are not uploaded.

## Requirements

Use a recent desktop version of Google Chrome or Microsoft Edge. Folder selection and deletion use the browser File System Access API.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL shown by Vite.

## Build

```bash
npm run build
npm run preview
```

## Important

Deleting files is permanent. Review the selected photos carefully and keep a backup before confirming deletion. Similar-photo detection is approximate; always review matches before deleting.
