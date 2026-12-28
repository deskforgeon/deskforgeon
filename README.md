# Deskforgeon

English · [简体中文](README.zh-CN.md)

Free desktop tools for Windows: desktop boxes that tidy your icons, weather, world clock, a calendar with dates and appointments, exchange rates, system monitor, notes, disk cleanup, disk space analysis and privacy cleanup. No ads, no promotional pop-ups, no account.

![Deskforgeon cards on a Windows desktop: weather, apps, exchange rates, world clock, documents, system monitor, a note, folders and pictures](screenshot.en.png)

## Download

Windows 10 and 11 (64-bit). Get the installer from [GitHub Releases](https://github.com/deskforgeon/deskforgeon/releases). Once installed, it updates itself.

## What it does

### Tidy desktop

- **Boxes** – desktop items sorted into Apps, Folders, Documents, Pictures and Other, with groups inside each box (PDF, Office, Text, E-books, Other, or your own). **Sorting never moves your files**: they stay in your desktop folder, so there is nothing to look for after uninstalling. Windows' own desktop icons are hidden while the boxes are shown and come back when you hide the cards or quit. A desktop view of a folder shows any other folder (for example one on drive D) on the desktop, with its files left where they are.
- **Drag and drop** – drag files from a box straight into a chat window, browser or File Explorer, or from elsewhere into a box. Both ways make a copy; the original stays.
- **See your wallpaper** – double-click an empty spot on the desktop to hide all cards, and again to bring them back (you can turn this off).
- **Changing screens** – plug in or unplug a monitor or change the resolution: each screen setup keeps its own layout and gets it back.

### Desktop cards

- **Weather** for several cities, and a **world clock**.
- **Calendar** – birthdays and anniversaries (Gregorian or Chinese lunar), countdowns, monthly and weekly items, appointments with a time, and “days since”. A list sorted by how soon things come, plus week and month views with public holidays (China, United States and Italy so far; the week starts on the day usual in your region, which you can change) and, with the lunar calendar on, lunar dates, solar terms and traditional festivals. A Windows notification on the day, when the reminder starts, or a few minutes before an appointment (you can turn it off). Today's date can also be shown in a second calendar (Chinese lunar, Islamic, Hebrew or Persian). Lunar dates come from the Hong Kong Observatory tables. Everything stays on your computer.
- **Exchange rates** – ECB daily reference rates (USD/CNY and EUR/CNY by default; add your own pairs) with 7-day, 30-day, 6-month and 1-year trends. Reference rates, not live quotes.
- **System monitor** – CPU, GPU (load, memory, temperature where Windows reports it), memory and network, updated every second. Read from the same Windows counters as Task Manager, without administrator rights or drivers; it only samples while the card is shown.
- **Notes** that save as you type. A note can also be a checklist: press Enter for the next item, tick items off, and completed items move to the bottom.

### Cleanup and disk space

- **Cleanup** – temporary files, crash dumps, graphics shader caches, and the caches of browsers, chat apps and code editors. Each type says what it is and where it is. Emptying the Recycle Bin is off by default and asks again. The result shows the real free disk space before and after.
- **Space** – see what fills a drive: folder by folder, the 50 largest files, and old installers in Downloads. It only reads; what you choose goes to the Recycle Bin.
- **Privacy cleanup** – your own account's recent files, Run/address-bar/search history, activity history, clipboard, DNS cache, and per-browser history, cookies and form data. No administrator rights; browser passwords are never touched.

Every cleanup works the same way: scan, show what was found, you tick, each item is re-checked, deleted, and only counted once it is verified gone. The cleanup log keeps counts only, never names, paths or URLs.

### Backup and updates

- **Backup** – layout, notes, events and settings are saved once a day, the latest 10 kept. You can also export them to a file and import it on another computer.
- **Updates** – downloaded in the background and installed when you quit (you can switch to “ask me first” or turn automatic checks off). Every update manifest is signed with our own key and checked before anything is downloaded; the installer must match the signed size and SHA-512.

## Build and test

Requires Windows and Node.js 24. Tested on Windows 11; Windows 10 is not tested yet.

```
npm ci
npm test              # core tests (also run on Linux/macOS)
npm run selftest      # the app on your real desktop, in generated folders and a sandbox registry key
npm start             # run it
npm run installer     # build dist\Deskforgeon-Setup-<version>.exe
```

`npm run selftest` never touches your desktop files, temp folder or usage records: it builds a fake desktop and fake cleanup folders, uses the registry key `HKCU\Software\Deskforgeon\SelfTest` and deletes it afterwards. The app refuses `--selftest` without those folders.

## Translations

Each language is one file in [`src/locales/`](src/locales/). We maintain English and Simplified Chinese; other languages are welcome as pull requests – see [`src/locales/README.md`](src/locales/README.md).

## Weather data

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Its free API is for non-commercial use only; builds that are sold or used commercially must use another source (`scripts/release-check.mjs` blocks a release on the free API).

## Exchange-rate data

Euro foreign exchange reference rates from the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), published once a day on working days, for information only. Pairs without the euro are calculated from two ECB rates.

## License

GPL-3.0-only. See [LICENSE](LICENSE).

Author: [pierceliu.top](https://www.pierceliu.top/en)
