// SPDX-License-Identifier: 0BSD
// Real add-on manifests as published on 2026-12-16 (official collection and public instances), trimmed to the
// fields the provider reads: genre option lists are cut to two, descriptions and artwork are dropped.
// The Torrentio debrid key is a placeholder. Nothing here is contacted by the tests.

// Cinemeta (official, protected)
export const cinemeta = { transportUrl: "https://v3-cinemeta.strem.io/manifest.json",
    manifest: {"id": "com.linvo.cinemeta", "name": "Cinemeta", "version": "3.0.14", "types": ["movie", "series"], "resources": ["catalog", "meta", "addon_catalog"], "idPrefixes": ["tt"], "behaviorHints": {"newEpisodeNotifications": true}, "catalogs": [
        {"type": "movie", "id": "top", "name": "Popular", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "search"}, {"name": "skip"}], "extraSupported": ["search", "genre", "skip"]},
        {"type": "series", "id": "top", "name": "Popular", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "search"}, {"name": "skip"}], "extraSupported": ["search", "genre", "skip"]},
        {"type": "movie", "id": "year", "name": "New", "extra": [{"name": "genre", "isRequired": true, "options": ["2026", "2025"]}, {"name": "skip"}], "extraSupported": ["genre", "skip"], "extraRequired": ["genre"]},
        {"type": "series", "id": "year", "name": "New", "extra": [{"name": "genre", "isRequired": true, "options": ["2026", "2025"]}, {"name": "skip"}], "extraSupported": ["genre", "skip"], "extraRequired": ["genre"]},
        {"type": "movie", "id": "imdbRating", "name": "Featured", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}], "extraSupported": ["genre", "skip"]},
        {"type": "series", "id": "imdbRating", "name": "Featured", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}], "extraSupported": ["genre", "skip"]},
        {"type": "series", "id": "last-videos", "name": "Last videos", "extra": [{"name": "lastVideosIds", "isRequired": true}], "extraSupported": ["lastVideosIds"], "extraRequired": ["lastVideosIds"]},
        {"type": "series", "id": "calendar-videos", "name": "Calendar videos", "extra": [{"name": "calendarVideosIds", "isRequired": true}], "extraSupported": ["calendarVideosIds"], "extraRequired": ["calendarVideosIds"]}
    ]} };
// Local Files (without catalog support) (official default)
export const local = { transportUrl: "http://127.0.0.1:11470/local-addon/manifest.json",
    manifest: {"id": "org.stremio.local", "name": "Local Files (without catalog support)", "version": "1.10.0", "types": ["movie", "series", "other"], "resources": [{"idPrefixes": ["local:", "bt:"], "name": "meta", "types": ["other"]}, {"idPrefixes": ["tt"], "name": "stream", "types": ["movie", "series"]}], "catalogs": []} };
// OpenSubtitles (official, legacy protocol)
export const opensubtitlesLegacy = { transportUrl: "https://opensubtitles.strem.io/stremio/v1",
    manifest: {"id": "org.stremio.opensubtitles", "name": "OpenSubtitles", "version": "0.24.0", "types": ["series", "movie", "other"], "resources": ["subtitles"], "catalogs": []} };
// OpenSubtitles v3 (official)
export const opensubtitlesV3 = { transportUrl: "https://opensubtitles-v3.strem.io/manifest.json",
    manifest: {"id": "org.stremio.opensubtitlesv3", "name": "OpenSubtitles v3", "version": "1.0.0", "types": ["movie", "series"], "resources": ["subtitles"], "idPrefixes": ["tt"], "catalogs": []} };
// WatchHub (official)
export const watchhub = { transportUrl: "https://watchhub.strem.io/manifest.json",
    manifest: {"id": "org.stremio.watchhub", "name": "WatchHub", "version": "1.15.0", "types": ["movie", "series"], "resources": ["stream"], "idPrefixes": ["tt"], "catalogs": []} };
// YouTube (official (YouTube))
export const youtube = { transportUrl: "https://v3-channels.strem.io/manifest.json",
    manifest: {"id": "com.linvo.stremiochannels", "name": "YouTube", "version": "1.30.7", "types": ["channel"], "resources": ["catalog", "meta"], "idPrefixes": ["yt_id:"], "catalogs": [
        {"type": "channel", "id": "top", "name": null, "extra": [{"name": "search"}, {"name": "genre", "options": ["Animation", "Automotive"]}, {"name": "skip"}]},
        {"type": "channel", "id": "videos", "name": null, "extra": [{"name": "search", "isRequired": true}]}
    ]} };
// Public Domain Movies (official)
export const publicDomainMovies = { transportUrl: "https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json",
    manifest: {"id": "org.stremio.pubdomainmovies", "name": "Public Domain Movies", "version": "1.0.0", "types": ["movie"], "resources": ["catalog", "stream"], "idPrefixes": ["tt"], "catalogs": [
        {"type": "movie", "id": "publicdomainmovies", "name": null, "extra": [{"name": "skip"}, {"name": "search"}]}
    ]} };
// Torrentio (base)
export const torrentio = { transportUrl: "https://torrentio.strem.fun/manifest.json",
    manifest: {"id": "com.stremio.torrentio.addon", "name": "Torrentio", "version": "0.0.15", "types": ["movie", "series", "anime", "other"], "resources": [{"name": "stream", "types": ["movie", "series", "anime"], "idPrefixes": ["tt", "kitsu"]}], "behaviorHints": {"configurable": true, "configurationRequired": false}, "catalogs": []} };
// Torrentio RD (configured with a debrid key)
export const torrentioDebrid = { transportUrl: "https://torrentio.strem.fun/realdebrid=fixture-key/manifest.json",
    manifest: {"id": "com.stremio.torrentio.addon", "name": "Torrentio RD", "version": "0.0.15", "types": ["movie", "series", "anime", "other"], "resources": [{"name": "stream", "types": ["movie", "series", "anime"], "idPrefixes": ["tt", "kitsu"]}, {"name": "meta", "types": ["other"], "idPrefixes": ["realdebrid"]}], "behaviorHints": {"configurable": true, "configurationRequired": false}, "catalogs": [
        {"type": "other", "id": "torrentio-realdebrid", "name": "RealDebrid", "extra": [{"name": "skip"}]}
    ]} };
// Comet | ElfHosted (base)
export const comet = { transportUrl: "https://comet.elfhosted.com/manifest.json",
    manifest: {"id": "comet.elfhosted.com", "name": "Comet | ElfHosted", "version": "2.0.0", "types": ["movie", "series", "anime", "other"], "resources": [{"name": "stream", "types": ["movie", "series"], "idPrefixes": ["tt", "kitsu"]}], "behaviorHints": {"configurable": true, "configurationRequired": false}, "catalogs": []} };
// MediaFusion | ElfHosted (base)
export const mediafusion = { transportUrl: "https://mediafusion.elfhosted.com/manifest.json",
    manifest: {"id": "stremio.addons.mediafusion|elfhosted", "name": "MediaFusion | ElfHosted", "version": "6.3.0", "types": ["movie", "series", "tv", "events"], "resources": ["catalog", {"idPrefixes": ["tt", "tmdb:", "tvdb:", "mal:", "mf", "dl"], "name": "stream", "types": ["movie", "series", "tv", "events"]}, {"idPrefixes": ["mf", "dl"], "name": "meta", "types": ["movie", "series", "tv", "events"]}], "behaviorHints": {"configurable": true, "configurationRequired": false}, "catalogs": []} };
// The Movie Database Addon (base)
export const tmdb = { transportUrl: "https://tmdb.elfhosted.com/manifest.json",
    manifest: {"id": "tmdb-addon", "name": "The Movie Database Addon", "version": "3.1.7", "types": ["movie", "series"], "resources": ["catalog", "meta"], "idPrefixes": ["tmdb:"], "behaviorHints": {"configurable": true, "configurationRequired": false}, "catalogs": [
        {"type": "movie", "id": "tmdb.top", "name": "Popular", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}]},
        {"type": "series", "id": "tmdb.top", "name": "Popular", "extra": [{"name": "genre", "options": ["Action & Adventure", "Animation"]}, {"name": "skip"}]},
        {"type": "movie", "id": "tmdb.year", "name": "Year", "extra": [{"name": "genre", "options": ["2026", "2025"]}, {"name": "skip"}]},
        {"type": "series", "id": "tmdb.year", "name": "Year", "extra": [{"name": "genre", "options": ["2026", "2025"]}, {"name": "skip"}]},
        {"type": "movie", "id": "tmdb.language", "name": "Language", "extra": [{"name": "genre", "options": ["English", "Afrikaans"]}, {"name": "skip"}]},
        {"type": "series", "id": "tmdb.language", "name": "Language", "extra": [{"name": "genre", "options": ["English", "Afrikaans"]}, {"name": "skip"}]},
        {"type": "movie", "id": "tmdb.trending", "name": "Trending", "extra": [{"name": "genre", "options": ["Day", "Week"]}, {"name": "skip"}]},
        {"type": "series", "id": "tmdb.trending", "name": "Trending", "extra": [{"name": "genre", "options": ["Day", "Week"]}, {"name": "skip"}]},
        {"type": "movie", "id": "tmdb.latest", "name": "Latest Releases", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}]},
        {"type": "series", "id": "tmdb.latest", "name": "Latest Releases", "extra": [{"name": "genre", "options": ["Action & Adventure", "Animation"]}, {"name": "skip"}]},
        {"type": "movie", "id": "tmdb.search", "name": "Search", "extra": [{"name": "search", "isRequired": true, "options": []}]},
        {"type": "series", "id": "tmdb.search", "name": "Search", "extra": [{"name": "search", "isRequired": true, "options": []}]}
    ]} };
// Anime Kitsu
export const animeKitsu = { transportUrl: "https://anime-kitsu.strem.fun/manifest.json",
    manifest: {"id": "community.anime.kitsu", "name": "Anime Kitsu", "version": "0.0.10", "types": ["anime", "movie", "series"], "resources": ["catalog", "meta", "subtitles"], "idPrefixes": ["kitsu", "mal", "anilist", "anidb"], "catalogs": [
        {"type": "anime", "id": "kitsu-anime-trending", "name": "Kitsu Trending"},
        {"type": "anime", "id": "kitsu-anime-airing", "name": "Kitsu Top Airing", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}]},
        {"type": "anime", "id": "kitsu-anime-popular", "name": "Kitsu Most Popular", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}]},
        {"type": "anime", "id": "kitsu-anime-rating", "name": "Kitsu Highest Rated", "extra": [{"name": "genre", "options": ["Action", "Adventure"]}, {"name": "skip"}]},
        {"type": "anime", "id": "kitsu-anime-list", "name": "Kitsu", "extra": [{"name": "search", "isRequired": true}, {"name": "lastVideosIds"}, {"name": "skip"}]},
        {"type": "series", "id": "kitsu-anime-last-videos", "name": "Last videos", "extra": [{"name": "lastVideosIds", "isRequired": true}]}
    ]} };
// Streaming Catalogs (base)
export const streamingCatalogs = { transportUrl: "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json",
    manifest: {"id": "pw.ers.netflix-catalog", "name": "Streaming Catalogs", "version": "1.1.1", "types": ["movie", "series"], "resources": ["catalog"], "idPrefixes": ["tt"], "behaviorHints": {"configurable": true}, "catalogs": [
        {"type": "movie", "id": "nfx", "name": "Netflix"},
        {"type": "series", "id": "nfx", "name": "Netflix"},
        {"type": "movie", "id": "hbm", "name": "HBO Max"},
        {"type": "series", "id": "hbm", "name": "HBO Max"},
        {"type": "movie", "id": "dnp", "name": "Disney+"},
        {"type": "series", "id": "dnp", "name": "Disney+"},
        {"type": "movie", "id": "amp", "name": "Prime  Video"},
        {"type": "series", "id": "amp", "name": "Prime Video"},
        {"type": "movie", "id": "atp", "name": "Apple TV+"},
        {"type": "series", "id": "atp", "name": "Apple TV+"}
    ]} };
// AIOStreams | ElfHosted (base, unconfigured)
export const aiostreams = { transportUrl: "https://aiostreams.elfhosted.com/stremio/manifest.json",
    manifest: {"id": "com.aiostreams.viren070", "name": "AIOStreams | ElfHosted", "version": "2.39.2", "types": [], "resources": [], "behaviorHints": {"configurable": true, "configurationRequired": true}, "catalogs": []} };
// Classic Films 1900-1999 (public, a static GitHub Pages site: it serves files, so any other path is a 404).
// Not in the account collection below; published on 2026-12-17.
export const classics = { transportUrl: "https://lu70707.github.io/stremio-classics/manifest.json",
    manifest: {"id": "com.lu70707.ia-classics", "name": "Classic Films 1900-1999", "version": "1.1.0", "types": ["movie"], "resources": ["catalog", "meta", "stream"], "idPrefixes": ["iaf-"], "catalogs": [
        {"type": "movie", "id": "ia-classics", "name": "Classic Films 1900-1999", "extra": [{"name": "genre", "options": ["1910s", "1920s"]}, {"name": "skip"}]}
    ]} };
export const collection = [cinemeta, local, opensubtitlesLegacy, opensubtitlesV3, watchhub, youtube, publicDomainMovies, torrentio, torrentioDebrid, comet, mediafusion, tmdb, animeKitsu, streamingCatalogs, aiostreams];

// The same add-ons as a Stremio account stores them. stremio-core (src/types/addon/manifest.rs) saves every
// manifest it installs through serde without skip_serializing_if: an absent optional field is written as null
// (contactEmail, description, logo, background, idPrefixes, a resource's types and idPrefixes, a catalogue's name),
// fields it does not know are dropped, and every extra property and behaviour hint is spelled out. A catalogue
// with an "extra" list keeps only that list; one without keeps empty extraRequired/extraSupported lists.
// Torrentio declares its ID prefixes per resource, so its stored manifest has "idPrefixes": null.
export const stored = {
    torrentioDebrid: { transportUrl: "https://torrentio.strem.fun/realdebrid=fixture-key/manifest.json", flags: {"official": false, "protected": false},
        manifest: {"id": "com.stremio.torrentio.addon", "version": "0.0.15", "name": "Torrentio RD", "contactEmail": null, "description": "Provides torrent streams from scraped torrent providers. … and RealDebrid enabled.", "logo": "https://torrentio.strem.fun/images/logo_v1.png", "background": "https://torrentio.strem.fun/images/background_v1.jpg", "types": ["movie", "series", "anime", "other"], "resources": [{"name": "stream", "types": ["movie", "series", "anime"], "idPrefixes": ["tt", "kitsu"]}, {"name": "meta", "types": ["other"], "idPrefixes": ["realdebrid"]}], "idPrefixes": null, "catalogs": [
            {"id": "torrentio-realdebrid", "type": "other", "name": "RealDebrid", "extra": [{"name": "skip", "isRequired": false, "options": [], "optionsLimit": 1}]}
        ], "addonCatalogs": [], "behaviorHints": {"adult": false, "p2p": false, "configurable": true, "configurationRequired": false, "epgProvider": false}} },
    cinemeta: { transportUrl: "https://v3-cinemeta.strem.io/manifest.json", flags: {"official": true, "protected": true},
        manifest: {"id": "com.linvo.cinemeta", "version": "3.0.14", "name": "Cinemeta", "contactEmail": null, "description": "The official addon for movie and series catalogs", "logo": null, "background": null, "types": ["movie", "series"], "resources": ["catalog", "meta", "addon_catalog"], "idPrefixes": ["tt"], "catalogs": [
            {"id": "top", "type": "movie", "name": "Popular", "extra": [{"name": "genre", "isRequired": false, "options": ["Action", "Adventure"], "optionsLimit": 1}, {"name": "search", "isRequired": false, "options": [], "optionsLimit": 1}, {"name": "skip", "isRequired": false, "options": [], "optionsLimit": 1}]},
            {"id": "top", "type": "series", "name": "Popular", "extra": [{"name": "genre", "isRequired": false, "options": ["Action", "Adventure"], "optionsLimit": 1}, {"name": "search", "isRequired": false, "options": [], "optionsLimit": 1}, {"name": "skip", "isRequired": false, "options": [], "optionsLimit": 1}]},
            {"id": "year", "type": "movie", "name": "New", "extra": [{"name": "genre", "isRequired": true, "options": ["2026", "2025"], "optionsLimit": 1}, {"name": "skip", "isRequired": false, "options": [], "optionsLimit": 1}]},
            {"id": "imdbRating", "type": "movie", "name": "Featured", "extra": [{"name": "genre", "isRequired": false, "options": ["Action", "Adventure"], "optionsLimit": 1}, {"name": "skip", "isRequired": false, "options": [], "optionsLimit": 1}]},
            {"id": "last-videos", "type": "series", "name": "Last videos", "extra": [{"name": "lastVideosIds", "isRequired": true, "options": [], "optionsLimit": 100}]}
        ], "addonCatalogs": [
            {"id": "official", "type": "all", "name": "Official", "extraRequired": [], "extraSupported": []},
            {"id": "community", "type": "all", "name": "Community", "extraRequired": [], "extraSupported": []}
        ], "behaviorHints": {"adult": false, "p2p": false, "configurable": false, "configurationRequired": false, "epgProvider": false}} },
    opensubtitlesV3: { transportUrl: "https://opensubtitles-v3.strem.io/manifest.json", flags: {"official": true, "protected": false},
        manifest: {"id": "org.stremio.opensubtitlesv3", "version": "1.0.0", "name": "OpenSubtitles v3", "contactEmail": null, "description": "OpenSubtitles v3 Addon for Stremio", "logo": "http://www.strem.io/images/addons/opensubtitles-logo.png", "background": null, "types": ["movie", "series"], "resources": ["subtitles"], "idPrefixes": ["tt"], "catalogs": [], "addonCatalogs": [], "behaviorHints": {"adult": false, "p2p": false, "configurable": false, "configurationRequired": false, "epgProvider": false}} },
    streamingCatalogs: { transportUrl: "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json", flags: {"official": false, "protected": false},
        manifest: {"id": "pw.ers.netflix-catalog", "version": "1.1.1", "name": "Streaming Catalogs", "contactEmail": null, "description": "Trending movies and series on Netflix, HBO Max, Disney+, Apple TV+ and more.", "logo": "https://play-lh.googleusercontent.com/netflix-catalog-logo", "background": null, "types": ["movie", "series"], "resources": ["catalog"], "idPrefixes": ["tt"], "catalogs": [
            {"id": "nfx", "type": "movie", "name": "Netflix", "extraRequired": [], "extraSupported": []},
            {"id": "nfx", "type": "series", "name": "Netflix", "extraRequired": [], "extraSupported": []},
            {"id": "hbm", "type": "movie", "name": "HBO Max", "extraRequired": [], "extraSupported": []}
        ], "addonCatalogs": [], "behaviorHints": {"adult": false, "p2p": false, "configurable": true, "configurationRequired": false, "epgProvider": false}} }
};
