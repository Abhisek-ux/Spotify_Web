console.log("Lets write JavaScript");

// Globals
let currentSong = new Audio();
let songs = [];      // filenames (strings) for the currently displayed playlist
let allSongs = [];   // { name: "file.mp3", folder: "songs/albumName" } for full app search
let currFolder = ""; // e.g. "songs/ncs" (no leading slash in our stored value)

// --- util ---
function secondsToMinutesSeconds(seconds) {
    if (isNaN(seconds) || seconds < 0) return "00:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// --- fetch helpers ---
async function fetchText(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Failed to fetch ${url}: ${r.status}`);
    return await r.text();
}

// Parse directory listing HTML and return anchor elements array
function anchorsFromHtml(html) {
    const div = document.createElement("div");
    div.innerHTML = html;
    return Array.from(div.getElementsByTagName("a"));
}

// Fetch mp3 filenames from a folder path (folderPath like "songs/ncs")
async function fetchMp3sFromFolder(folderPath) {
    try {
        const text = await fetchText(`/${folderPath}/`);
        const anchors = anchorsFromHtml(text);
        const mp3s = [];
        for (const a of anchors) {
            if (a.href.endsWith(".mp3")) {
                // get just filename
                mp3s.push(a.href.split("/").pop());
            }
        }
        return mp3s;
    } catch (err) {
        console.warn(`Could not fetch folder ${folderPath}:`, err);
        return [];
    }
}

// Load all albums present under /songs/ and populate allSongs
async function loadAllSongs() {
    allSongs = []; // reset (avoid duplicates on multiple calls)
    try {
        const html = await fetchText(`/songs/`);
        const anchors = anchorsFromHtml(html);

        // Extract unique folder names
        const folders = anchors
            .filter(a => a.href.includes("/songs") && !a.href.includes(".htaccess") && new URL(a.href).pathname !== "/songs")
            .map(a => new URL(a.href).pathname.split("/").filter(Boolean).pop());
        const uniqueFolders = [...new Set(folders)];

        // For each folder, fetch mp3s and add to allSongs
        for (const folder of uniqueFolders) {
            const folderPath = `songs/${folder}`;
            const mp3s = await fetchMp3sFromFolder(folderPath);
            for (const mp3 of mp3s) {
                allSongs.push({ name: mp3, folder: folderPath });
            }
        }

        console.log("Loaded allSongs:", allSongs.length, "items");
    } catch (err) {
        console.error("Failed to load albums list from /songs/:", err);
    }
}

// --- rendering ---
function renderSongList(items) {
    // items: array of either strings (filenames) or objects {name, folder}
    const ul = document.querySelector(".songList ul");
    if (!ul) {
        console.error("No .songList ul found in DOM");
        return;
    }
    ul.innerHTML = "";

    // Create list items with data attributes (safe event binding)
    for (const item of items) {
        let name, folder;
        if (typeof item === "string") {
            name = item;
            folder = currFolder || ""; // current folder expected to be set
        } else {
            name = item.name;
            folder = item.folder;
        }

        // create li element
        const li = document.createElement("li");
        li.setAttribute("data-name", name);
        li.setAttribute("data-folder", folder);
        li.style.cursor = "pointer";
        li.innerHTML = `
            <img class="invert" width="34" src="img/music.svg" alt="">
            <div class="info">
                <div>${decodeURIComponent(name).replaceAll("%20", " ")}</div>
              
            </div>
            <div class="playnow">
                <img class="invert play-icon" src="img/play.svg" alt="">
            </div>`;

        // clicking the whole LI (except icon) will play the song
        li.addEventListener("click", (e) => {
            if (e.target && e.target.closest(".playnow")) return; // avoid when click is on the play icon
            currFolder = folder || currFolder;
            playMusic(name, false);
        });

        ul.appendChild(li);
    }

    // update `songs` global to the currently visible list of filenames
    songs = Array.from(ul.querySelectorAll("li")).map(li => li.dataset.name);

    // Ensure sidebar icons have event listeners
    // (call after rendering so new nodes get listeners)
    setupSidebarControls();
}

// --- main folder loader that renders current folder ---
async function getSongs(folderPath) {
    // folderPath expected like "songs/ncs" or "songs/albumName"
    currFolder = folderPath;
    const mp3s = await fetchMp3sFromFolder(folderPath);
    // Also ensure these mp3s are included in allSongs (avoid duplicates)
    for (const mp3 of mp3s) {
        const exists = allSongs.find(s => s.name === mp3 && s.folder === folderPath);
        if (!exists) allSongs.push({ name: mp3, folder: folderPath });
    }
    renderSongList(mp3s); // render by filename (strings)
    return mp3s;
}

// --- play logic ---
// helper: get decoded filename of currently loaded audio src (or null)
function getCurrentLoadedFile() {
    if (!currentSong.src) return null;
    return decodeURIComponent(currentSong.src.split("/").pop());
}

const playMusic = (track, pause = false) => {
    if (!track) return console.warn("playMusic called without track");

    // requested filename decoded
    const requestedFile = decodeURIComponent(track);

    // current loaded decoded filename
    const loadedFile = getCurrentLoadedFile();

    // If same file is already loaded, toggle without reloading src
    if (loadedFile === requestedFile) {
        if (pause) {
            currentSong.pause();
        } else {
            currentSong.play().catch(e => console.warn("Playback fail:", e));
        }
    } else {
        // different file: set currFolder must already be set by caller
        const src = `/${currFolder}/` + track;
        currentSong.src = src;
        if (!pause) {
            currentSong.play().catch(e => console.warn("Playback fail:", e));
        }
    }

    // Update main play button
    const playBtn = document.getElementById("play");
    if (playBtn) playBtn.src = currentSong.paused ? "img/play.svg" : "img/pause.svg";

    // Update song info UI
    const infoEl = document.querySelector(".songinfo");
    if (infoEl) infoEl.innerHTML = requestedFile.replaceAll("%20", " ");

    // Reset time display
    const timeEl = document.querySelector(".songtime");
    if (timeEl) timeEl.innerHTML = "00:00 / 00:00";

    // Sync sidebar UI
    updateSidebarHighlight(requestedFile);
};

// update sidebar highlight & icons
function updateSidebarHighlight(trackName) {
    // trackName expected already decoded (or null)
    const decodedActive = trackName ? decodeURIComponent(trackName) : null;

    const allLis = document.querySelectorAll(".songList ul li");
    allLis.forEach(li => {
        const icon = li.querySelector(".playnow img");
        const dataName = li.dataset.name ? decodeURIComponent(li.dataset.name) : "";

        const isCurrent = decodedActive && dataName === decodedActive;

        if (isCurrent && !currentSong.paused) {
            li.classList.add("playing");
            if (icon) icon.src = "img/pause.svg";
        } else {
            li.classList.remove("playing");
            if (icon) icon.src = "img/play.svg";
        }
    });
}

// setup sidebar icon listeners (safe re-attachment)
function setupSidebarControls() {
    const allLis = document.querySelectorAll(".songList ul li");

    allLis.forEach(li => {
        const playIcon = li.querySelector(".playnow img");
        const songName = li.dataset.name ? decodeURIComponent(li.dataset.name) : null;

        if (!playIcon || !songName) return;

        // Replace icon with a clone to remove old listeners (safe)
        const newIcon = playIcon.cloneNode(true);
        playIcon.parentNode.replaceChild(newIcon, playIcon);

        // Icon click toggles playback for that specific song
        newIcon.addEventListener("click", (e) => {
            e.stopPropagation();

            // current loaded file (decoded)
            const currentLoaded = getCurrentLoadedFile();

            if (currentLoaded === songName) {
                // same song — toggle pause/play without reloading
                if (currentSong.paused) {
                    currentSong.play().catch(err => console.warn("play fail:", err));
                } else {
                    currentSong.pause();
                }
            } else {
                // different song — ensure correct folder for this li, then play
                const folder = li.dataset.folder || currFolder;
                currFolder = folder;
                playMusic(songName, false);
            }
        });

        // clicking the whole li (outside icon) plays the song
        // (we already set li click in renderSongList, but this is safe to keep idempotent)
        // (no need to re-add; renderSongList attached general li click)
    });

    // keep main UI in sync with audio events
    // attach once: remove previous listeners by cloning audio? simpler: guard with a flag
    // We'll attach handlers but they are idempotent (no duplicates of functionality)
    currentSong.onplay = () => {
        const playBtn = document.getElementById("play");
        if (playBtn) playBtn.src = "img/pause.svg";
        const loaded = getCurrentLoadedFile();
        updateSidebarHighlight(loaded);
    };
    currentSong.onpause = () => {
        const playBtn = document.getElementById("play");
        if (playBtn) playBtn.src = "img/play.svg";
        // When paused, show play icons in sidebar (no highlighted "playing" state)
        updateSidebarHighlight(null);
    };
}

// --- albums grid (unchanged but safe) ---
async function displayAlbums() {
    try {
        const text = await fetchText(`/songs/`);
        const div = document.createElement("div");
        div.innerHTML = text;
        const anchors = Array.from(div.getElementsByTagName("a"));
        const cardContainer = document.querySelector(".cardContainer");
        if (!cardContainer) return;

        cardContainer.innerHTML = ""; // clear

        // build album cards
        const folders = anchors
            .filter(a => a.href.includes("/songs") && !a.href.includes(".htaccess") && new URL(a.href).pathname !== "/songs")
            .map(a => new URL(a.href).pathname.split("/").filter(Boolean).pop());

        const uniqueFolders = [...new Set(folders)];

        for (const folder of uniqueFolders) {
            try {
                const metaResp = await fetch(`/songs/${folder}/info.json`).then(r => r.json()).catch(() => null);
                const title = metaResp?.title || folder;
                const description = metaResp?.description || "";
                cardContainer.innerHTML += `
                    <div data-folder="${folder}" class="card">
                        <div class="play">▶</div>
                        <img src="/songs/${folder}/cover.jpg" alt="">
                        <h2>${title}</h2>
                        <p>${description}</p>
                    </div>`;
            } catch (err) {
                console.warn("Album meta fetch error for", folder, err);
            }
        }

        // attach listeners after DOM insertion
        Array.from(document.getElementsByClassName("card")).forEach(card => {
            card.addEventListener("click", async (ev) => {
                const folder = ev.currentTarget.dataset.folder;
                if (!folder) return;
                const folderPath = `songs/${folder}`;
                await getSongs(folderPath);
                currFolder = folderPath;
                if (songs.length > 0) playMusic(songs[0]);
            });
        });
    } catch (err) {
        console.warn("displayAlbums error:", err);
    }
}

// --- search setup ---
function setupSearchBar() {
    const searchInput = document.getElementById("searchInput");
    const searchBtn = document.getElementById("searchBtn");
    if (!searchInput) console.warn("No #searchInput found in DOM");
    if (!searchBtn) console.warn("No #searchBtn found in DOM");

    const runSearch = (query) => {
        query = (query || "").toLowerCase().trim();
        if (!query) {
            // empty -> render the current folder's songs
            renderSongList(songs.map(s => s)); // songs is array of filenames
            return;
        }
        const filtered = allSongs.filter(s => decodeURIComponent(s.name).toLowerCase().includes(query));
        renderSongList(filtered);
    };

    // live search
    if (searchInput) searchInput.addEventListener("input", (e) => runSearch(e.target.value));

    // search button
    if (searchBtn) searchBtn.addEventListener("click", () => runSearch(searchInput ? searchInput.value : ""));
}

// --- UI controls: play/prev/next/volume/seek/hamburger ---
function setupControls() {
    const playBtn = document.getElementById("play");
    const prevBtn = document.getElementById("previous");
    const nextBtn = document.getElementById("next");
    const seekbar = document.querySelector(".seekbar");
    const circle = document.querySelector(".circle");
    const volumeInput = document.querySelector(".range input");
    const volumeImg = document.querySelector(".volume > img");

    if (playBtn) {
        playBtn.addEventListener("click", () => {
            if (currentSong.paused) {
                currentSong.play();
                playBtn.src = "img/pause.svg";
            } else {
                currentSong.pause();
                playBtn.src = "img/play.svg";
            }
            // sync sidebar highlight/icons
            const loaded = getCurrentLoadedFile();
            updateSidebarHighlight(currentSong.paused ? null : loaded);
        });
    }

    currentSong.addEventListener("timeupdate", () => {
        const timeEl = document.querySelector(".songtime");
        const left = circle;
        if (!isNaN(currentSong.duration) && currentSong.duration > 0) {
            if (timeEl) timeEl.innerHTML = `${secondsToMinutesSeconds(currentSong.currentTime)} / ${secondsToMinutesSeconds(currentSong.duration)}`;
            if (left && seekbar) left.style.left = (currentSong.currentTime / currentSong.duration) * 100 + "%";
        }
    });

    if (seekbar) {
        seekbar.addEventListener("click", (e) => {
            const rect = seekbar.getBoundingClientRect();
            const percent = (e.clientX - rect.left) / rect.width;
            if (circle) circle.style.left = (percent * 100) + "%";
            if (!isNaN(currentSong.duration)) currentSong.currentTime = currentSong.duration * percent;
        });
    }

    if (volumeInput) {
        volumeInput.addEventListener("change", (e) => {
            currentSong.volume = parseInt(e.target.value) / 100;
            if (currentSong.volume > 0 && volumeImg) volumeImg.src = volumeImg.src.replace("mute.svg", "volume.svg");
        });
    }

    if (volumeImg) {
        volumeImg.addEventListener("click", (e) => {
            const img = e.target;
            if (img.src.includes("volume.svg")) {
                img.src = img.src.replace("volume.svg", "mute.svg");
                currentSong.volume = 0;
                if (volumeInput) volumeInput.value = 0;
            } else {
                img.src = img.src.replace("mute.svg", "volume.svg");
                currentSong.volume = 0.1;
                if (volumeInput) volumeInput.value = 10;
            }
        });
    }

    if (prevBtn) {
        prevBtn.addEventListener("click", () => {
            currentSong.pause();
            const currentFile = currentSong.src.split("/").pop();
            const idx = songs.indexOf(currentFile);
            if (idx > 0) {
                playMusic(songs[idx - 1]);
            }
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener("click", () => {
            currentSong.pause();
            const currentFile = currentSong.src.split("/").pop();
            const idx = songs.indexOf(currentFile);
            if (idx >= 0 && idx < songs.length - 1) {
                playMusic(songs[idx + 1]);
            }
        });
    }

    // hamburger / close
    const hamburger = document.querySelector(".hamburger");
    const closeBtn = document.querySelector(".close");
    const leftPanel = document.querySelector(".left");
    if (hamburger && leftPanel) hamburger.addEventListener("click", () => leftPanel.style.left = "0");
    if (closeBtn && leftPanel) closeBtn.addEventListener("click", () => leftPanel.style.left = "-120%");
}

//////////////////////////////////
// ----------------- Keyboard shortcuts (Space / Left / Right) -----------------
function setupKeyboardShortcuts() {
    // Helper: is user typing in an input-like control?
    function isTyping() {
        const el = document.activeElement;
        if (!el) return false;
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return true;
        if (el.isContentEditable) return true;
        return false;
    }

    // Helper: get decoded filename of currently loaded audio (or null)
    function getCurrentLoadedFile() {
        if (!currentSong.src) return null;
        return decodeURIComponent(currentSong.src.split("/").pop());
    }

    document.addEventListener("keydown", (e) => {
        if (isTyping()) return; // don't interfere when typing

        const key = e.key;

        // Spacebar: toggle play/pause
        if (key === " " || key === "Spacebar") {
            e.preventDefault(); // prevent page scroll
            const loaded = getCurrentLoadedFile();
            if (!loaded && songs.length > 0) {
                // start first song if none loaded
                playMusic(songs[0], false);
                return;
            }

            if (currentSong.paused) {
                currentSong.play().catch(err => console.warn("play failed:", err));
            } else {
                currentSong.pause();
            }

            // sync UI
            const playBtn = document.getElementById("play");
            if (playBtn) playBtn.src = currentSong.paused ? "img/play.svg" : "img/pause.svg";
            updateSidebarHighlight(currentSong.paused ? null : getCurrentLoadedFile());
            return;
        }

        // Right arrow: fast forward 10 seconds
        if (key === "ArrowRight") {
            e.preventDefault();
            // If no audio loaded, do nothing
            if (!currentSong.src) return;
            if (isNaN(currentSong.duration)) return; // can't seek if duration unknown

            const forwardBy = 10; // seconds
            let newTime = (currentSong.currentTime || 0) + forwardBy;
            if (newTime > currentSong.duration) newTime = currentSong.duration;
            currentSong.currentTime = newTime;

            // update UI time immediately
            const timeEl = document.querySelector(".songtime");
            if (timeEl) timeEl.innerHTML = `${secondsToMinutesSeconds(currentSong.currentTime)} / ${secondsToMinutesSeconds(currentSong.duration)}`;

            return;
        }

        // Left arrow: rewind 10 seconds
        if (key === "ArrowLeft") {
            e.preventDefault();
            if (!currentSong.src) return;
            const rewindBy = 10; // seconds
            let newTime = (currentSong.currentTime || 0) - rewindBy;
            if (newTime < 0) newTime = 0;
            currentSong.currentTime = newTime;

            // update UI time immediately
            const timeEl = document.querySelector(".songtime");
            if (timeEl) timeEl.innerHTML = `${secondsToMinutesSeconds(currentSong.currentTime)} / ${secondsToMinutesSeconds(currentSong.duration)}`;

            return;
        }
    }, false);
}
//////////////////////////

// --- bootstrap main ---
async function main() {
    try {
        // 1) build full library (allSongs)
        await loadAllSongs();

        // 2) load default playlist and render it
        await getSongs("songs/Bhajan");
        if (songs.length > 0) playMusic(songs[0]);

        // 3) show album cards
        await displayAlbums();

        // 4) wire search + controls
        setupSearchBar();
        setupControls();
        setupSidebarControls();
        setupKeyboardShortcuts();
        getCurrentLoadedFile()


        // ✅ 5) Auto-play next song when current ends
        currentSong.addEventListener("ended", () => {
            let currentIndex = songs.indexOf(
                currentSong.src.split("/").pop() // get current filename
            );

            if (currentIndex !== -1 && currentIndex < songs.length - 1) {
                // play next song
                playMusic(songs[currentIndex + 1]);
            } else {
                console.log("Playlist ended.");
            }
        });

    } catch (err) {
        console.error("main error:", err);
    }
}

main();
