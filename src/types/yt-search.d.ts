declare module 'yt-search' {
  interface Duration {
    seconds: number;
    timestamp: string;
  }

  interface Video {
    videoId: string;
    title: string;
    description: string;
    image: string;
    duration: Duration;
    durationStr?: string;
    durationRaw?: string;
    seconds: number;
    timestamp: string;
    views: number;
    ago: string;
    author: { name: string; channelId?: string; url: string };
    url: string;
    type: 'video';
  }

  interface SearchOptions {
    query: string;
    maxResults?: number;
    pageStart?: number;
    pageEnd?: number;
    type?: 'video' | 'channel' | 'playlist' | 'movie';
    category?: string;
    safeSearch?: boolean;
    duration?: 'short' | 'long';
    sort?: 'relevance' | 'uploadDate' | 'viewCount' | 'rating';
    uploadDate?: 'today' | 'week' | 'month' | 'year';
    features?: string[];
    videoDefinition?: 'high' | 'standard';
    videoDimension?: '2d' | '3d';
    videoDuration?: 'short' | 'medium' | 'long';
    videoEmbeddable?: boolean;
    videoLicense?: 'any' | 'creativeCommon' | 'youtube';
    videoSyndicated?: boolean;
    videoType?: 'any' | 'episode' | 'movie';
    regionCode?: string;
    relevanceLanguage?: string;
    location?: string;
    locationRadius?: string;
    pageToken?: string;
    maxResults?: number;
    order?: string;
    part?: string;
  }

  interface SearchResult {
    videos: Video[];
    channels: Array<{ channelId: string; name: string; url: string; thumbnails: string[] }>;
    playlists: Array<{ playlistId: string; title: string; url: string; thumbnails: string[] }>;
    accounts: Array<{ accountId: string; name: string; url: string; thumbnails: string[] }>;
  }

  function ytSearch(options: SearchOptions | string): Promise<SearchResult>;
  function ytSearch(options: { query: string; maxResults?: number }): Promise<{ videos: Video[] }>;

  export = ytSearch;
}