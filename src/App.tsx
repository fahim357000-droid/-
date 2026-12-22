import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Check,
  ChevronDown,
  Clapperboard,
  Clock,
  Compass,
  Download,
  Film,
  Globe,
  GripVertical,
  Heart,
  Laugh,
  LogOut,
  MessageCircle,
  Monitor,
  Moon,
  Music,
  Newspaper,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Smartphone,
  Smile,
  Sparkles,
  Trophy,
  Tv,
  UserCheck,
  X,
} from 'lucide-react';
import { AddPlaylistModal } from './components/AddPlaylistModal.tsx';
import { AdminPanelModal } from './components/AdminPanelModal.tsx';
import { ChannelLogo } from './components/ChannelLogo.tsx';
import { CountrySidebar } from './components/CountrySidebar.tsx';
import { DownloadAppModal } from './components/DownloadAppModal.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { SubscriptionModal } from './components/SubscriptionModal.tsx';
import { SupportSection } from './components/SupportSection.tsx';
import { VideoPlayer } from './components/VideoPlayer.tsx';
import { buildWhatsappUrl } from './config/appConfig.ts';
import { usePWAInstall, type DevicePlatform } from './hooks/usePWAInstall.ts';
import { TRANSLATIONS, type Lang } from './i18n/translations.ts';
import type { AppSettings, AuthSession, CatalogResponse, CategorySummary, CountrySummary, TvChannel } from './types/tv.ts';
import {
  clearAuthToken,
  getSavedAuthToken,
  getSavedDeviceMac,
  saveAuthToken,
  saveDeviceMac,
} from './utils/deviceId.ts';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, getFreshIdToken, isVerifiedGoogleUser, signOutCloudAdmin } from './firebase.ts';
import { loadPublicCloudConfig } from './utils/cloudSync.ts';
import floralFruitBg from './assets/images/floral_fruit_bg_1797902507867.jpg';

const VERIFIED_PRIORITY_CHANNELS: TvChannel[] = [
  // --- Bangladesh News & Major Channels (Direct Verified HLS) ---
  {
    id: 'SomoyTV.bd',
    name: 'Somoy TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: 'https://i.ibb.co/kgf3jmSJ/1000044379.png',
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/somoy_tv_720/index.m3u8', quality: '720p' },
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/somoy_tv_480/index.m3u8', quality: '360p' },
    ],
  },
  {
    id: 'JamunaTV.bd',
    name: 'Jamuna TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/jamuna_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'EkattorTV.bd',
    name: 'Ekattor TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ekattor_tv_720/index.m3u8', quality: '720p' },
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ekattor_tv_480/index.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'IndependentTV.bd',
    name: 'Independent TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/independent_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'Channel24.bd',
    name: 'Channel 24',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/channel_24.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'News24BD.bd',
    name: 'News 24 BD',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/news_24_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DBCNews.bd',
    name: 'DBC News',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/dbc_news.m3u8', quality: '720p' },
      {
        url: 'https://app24.jagobd.com.bd/c3VydmVyX8RpbEU9Mi8xNy8yMFDEEHGcfRgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcEdsEfeDeKiNkVN3PTOmdFseWRtaW51aiPhnPTI2/dbcnews.stream/tracks-v1a1/mono.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ATNNews.bd',
    name: 'ATN News',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/atn_news.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'EkhonTV.bd',
    name: 'Ekhon TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ekhon_tv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ATNBangla.bd',
    name: 'ATN Bangla',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/atn_bangla.m3u8', quality: '720p' },
      {
        url: 'https://app24.jagobd.com.bd/c3VydmVyX8RpbEU9Mi8xNy8yMFDEEHGcfRgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcEdsEfeDeKiNkVN3PTOmdFseWRtaW51aiPhnPTI2/atnbd-8-org.stream/tracks-v1a1/mono.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ChannelI.bd',
    name: 'Channel i',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/channel_i_hd.m3u8', quality: '720p' },
      {
        url: 'https://app24.jagobd.com.bd/c3VydmVyX8RpbEU9Mi8xNy8yMFDEEHGcfRgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcEdsEfeDeKiNkVN3PTOmdFseWRtaW51aiPhnPTI2/channeli-8-org.stream/tracks-v1a1/mono.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'NTV.bd',
    name: 'NTV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ntv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'RTV.bd',
    name: 'RTV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/rtv_hd.m3u8', quality: '720p' },
      {
        url: 'https://app24.jagobd.com.bd/c3VydmVyX8RpbEU9Mi8xNy8yMFDEEHGcfRgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcEdsEfeDeKiNkVN3PTOmdFseWRtaW51aiPhnPTI2/rtv-sg.stream/index.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'BanglaVision.bd',
    name: 'Bangla Vision',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/bangla_vision.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BoishakhiTV.bd',
    name: 'Boishakhi TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/boishakhi_tv.m3u8', quality: '720p' },
      { url: 'https://boishakhi.sonarbanglatv.com/boishakhi/boishakhitv/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DeshTV.bd',
    name: 'Desh TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/desh_tv.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'NagorikTV.bd',
    name: 'Nagorik TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/nagorik_tv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MaasrangaTV.bd',
    name: 'Maasranga TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/maasranga_tv_hd.m3u8', quality: '720p' },
      { url: 'https://mtv.sunplex.live/MAASRANGA/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DeeptoTV.bd',
    name: 'Deepto TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/deepto_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'SATV.bd',
    name: 'SA TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/sa_tv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BTVNational.bd',
    name: 'BTV National',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/btv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BTVWorld.bd',
    name: 'BTV World',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/btv_world.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BTVNews.bd',
    name: 'BTV News',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://bd-tv.sm-monirul-islam-rs.workers.dev/btv_news/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BTVChattogram.bd',
    name: 'BTV Chattogram',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/btv_ctg.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'EkusheyTV.bd',
    name: 'Ekushey TV (ETV)',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ekushey_tv.m3u8', quality: '720p' },
      { url: 'https://ekusheyserver.com/etvlivesn.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'GaziTV.bd',
    name: 'Gazi TV (GTV)',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['sports', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/gazi_tv_hd.m3u8', quality: '720p' },
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI2/gazibdz.stream/live-orgin/gazibdz.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'TSports.bd',
    name: 'T Sports',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['sports'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://live-us1.thaimomo.com/live-as/chtsport-1/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DurontoTV.bd',
    name: 'Duronto TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['kids', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/duronto_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'GreenTV.bd',
    name: 'Green TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['family', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/green_tv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'Channel9.bd',
    name: 'Channel 9',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/channel_9.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BanglaTV.bd',
    name: 'Bangla TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/bangla_tv_hd.m3u8', quality: '720p' },
    ],
  },

  // --- Kids & Cartoon Live Direct HLS Channels ---
  {
    id: 'SonyYay.in',
    name: 'Sony Yay!',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/sony_yay_d8vp2xm7qc1nw5z.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DiscoveryKids.in',
    name: 'Discovery Kids',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/discovery_kids.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'GreenGoldTV.in',
    name: 'Green Gold TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['kids', 'animation'],
    logo: 'https://i.ibb.co/TDPsPVkT/Greengoldtv.png',
    isFeatured: true,
    streams: [
      {
        url: 'https://cc-szrmqvu8zkg16.akamaized.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-szrmqvu8zkg16/greengold/stream/grngld/playlist.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'EpicKids.in',
    name: 'Epic Kids Digital (Gubbare)',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['kids', 'animation'],
    logo: 'https://xstreamcp-assets-msp.streamready.in/assets/LIVETV/LIVECHANNEL/LIVETV_LIVETVCHANNEL_GUBBARE/images/LOGO_HD/image.png',
    isFeatured: true,
    streams: [
      {
        url: 'https://cc-t8lqe1o99pszu.akamaized.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-t8lqe1o99pszu/playlist.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'CartoonNetwork.us',
    name: 'Cartoon Network',
    country: 'US',
    countryName: 'United States',
    countryFlag: '🇺🇸',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn4.skygo.mn/live/disk1/Cartoon_Network/HLSv3-FTA/Cartoon_Network.m3u8', quality: '720p' },
      { url: 'https://vodzong.mjunoon.tv:8087/streamtest/cartoon-network-87/live/87H/chunks.m3u8', quality: '720p' },
      { url: 'https://cdn-1.netplaygo.com.br/CARTOON_NETWORK/tracks-v1a3/mono.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'Nicktoons.us',
    name: 'Nicktoons',
    country: 'US',
    countryName: 'United States',
    countryFlag: '🇺🇸',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://tvsen5.aynaott.com/nicktoons/index.m3u8', quality: '720p' },
      { url: 'https://stmv2.srvif.com/nicktoons/nicktoons/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'NickJr.cz',
    name: 'Nick Jr.',
    country: 'US',
    countryName: 'United States',
    countryFlag: '🇺🇸',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://tvsen5.aynaott.com/nickjr/index.m3u8', quality: '720p' },
      { url: 'https://streaming.onnethn.com/NICK_JR/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MoonbugKids.us',
    name: 'Moonbug Kids',
    country: 'US',
    countryName: 'United States',
    countryFlag: '🇺🇸',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://tvsen6.aynaott.com/MoonbugKids/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'CartoonitoLatinAmerica.us',
    name: 'Cartoonito',
    country: 'US',
    countryName: 'United States',
    countryFlag: '🇺🇸',
    categories: ['kids', 'animation'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn-1.netplaygo.com.br/CARTOONITO/playlist.m3u8', quality: '720p' },
    ],
  },

  // --- More Bangladesh Live Channels ---
  {
    id: 'GlobalTV.bd',
    name: 'Global TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/global_tv_hd.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'AsianTV.bd',
    name: 'Asian TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/asian_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'BijoyTV.bd',
    name: 'Bijoy TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/bijoy_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MohonaTV.bd',
    name: 'Mohona TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/mohona_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'NexusTV.bd',
    name: 'Nexus TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/nexus_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MyTV.bd',
    name: 'My TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/my_tv.m3u8', quality: '720p' },
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI2/mytv-up-off.stream/live-orgin/mytv-up-off.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'AnandaTV.bd',
    name: 'Ananda TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/ananda_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ChannelS.bd',
    name: 'Channel S',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['culture', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/channel_s_hd.m3u8', quality: '720p' },
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI2/channels.stream/live-orgin/channels.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ChannelS.uk',
    name: 'Channel S UK',
    country: 'UK',
    countryName: 'United Kingdom',
    countryFlag: '🇬🇧',
    categories: ['culture', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI/chsukoff.stream/playlist.m3u8',
        quality: '576p',
      },
    ],
  },
  {
    id: 'JagoNews24.bd',
    name: 'Jago News 24',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI2/jagonews24.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'NANTV.bd',
    name: 'NAN TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://app.ncare.live/c3VydmVyX8RpbEU9Mi8xNy8yMDE0GIDU6RgzQ6NTAgdEoaeFzbF92YWxIZTO0U0ezN1IzMyfvcGVMZEJCTEFWeVN3PTOmdFsaWRtaW51aiPhnPTI2/nantv.stream/live-orgin/nantv.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ATNIslamicTV.bd',
    name: 'Islamic TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['religious'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://drk6xq0vhn.gpcdn.net/hls/islamic_tv.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MadaniChannelBangla.bd',
    name: 'Madani Channel Bangla',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['religious'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://streaming.madanichannel.tv/static/streaming-playlists/hls/d3e49b76-ac06-4689-a641-9200445b647f/master.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'PeaceTVBangla.ae',
    name: 'Peace TV Bangla',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['religious'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://dzkyvlfyge.erbvr.com/PeaceTvBangla/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DeenTV.uk',
    name: 'Deen TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['religious'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cd198.anystream.uk:9092/iqapp/d33ntv/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'News21BanglaTV.bd',
    name: 'News 21 Bangla TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'http://103.190.133.68:1935/news21live/live/playlist.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'DoyelTV.ca',
    name: 'Doyel TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://3d46w.doyeltv.com/memfs/aa3aa6f7-ec12-41a2-8183-a891e157bbf8.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ThikanaTV.bd',
    name: 'Thikana TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://5dd3981940faa.streamlock.net:443/thikanatv/thikanatv/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DeshiTV.ca',
    name: 'Deshi TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://deshitv.deshitv24.net/live/myStream/playlist.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'DesheBidesheTV.ca',
    name: 'Deshe Bideshe',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['culture', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://dbcanada.sonarbanglatv.com/deshebideshe/dbtv/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'RajdhaniTV.bd',
    name: 'Rajdhani TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.shariarsuvo.com/hls6/rajdhaniweb.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MatribhumiTV.bd',
    name: 'Matribhumi TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'http://live.playmax.live/matribhumi/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'MovieBangla.bd',
    name: 'Movie Bangla',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['movies'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'http://alvetv.com/moviebanglatv/8080/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ProbashiTVNews.ca',
    name: 'Probashi TV News',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'http://158.69.24.53:8080/probashi_tv/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'JonmoBhumiTV.au',
    name: 'JonmoBhumi TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general', 'culture'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://jtvs.ncare.live/Gznr84Woj7UEye3OPVeWq2ForboWAgdV/jonmobhumitv.stream/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ZBCinema.in',
    name: 'ZB Cinema',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['movies'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.zillarbarta.com/ZBCINEMA/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ZBMusic.in',
    name: 'ZB Music',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['music'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.zillarbarta.com/zbmusic/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'ZillarBartaNews.in',
    name: 'ZillarBarta News',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.zillarbarta.com/zillarbarta/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'OrangeBanglaTV.in',
    name: 'Orange Bangla TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1499/master.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'ZodiakTV.in',
    name: 'Zodiak TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://ranacable.duckdns.org/ZodiakTv/index.m3u8', quality: '720p' },
    ],
  },

  // --- Indian Bangla Entertainment, Movies, Music & News ---
  {
    id: 'StarJalsha.in',
    name: 'Star Jalsha',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://da86m1sqpm3o0.cloudfront.net/28072023/smil:starjalsha.smil/chunklist_b1928000.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ZeeBangla.in',
    name: 'Zee Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://drk6xq0vhn.gpcdn.net/hls/zee_bangla_a5dz1rb8wt4mk7p.m3u8',
        quality: '720p',
      },
      {
        url: 'https://raw.githubusercontent.com/amazeyourself/adaptive-streams/refs/heads/main/streams/in/YuppTV/ZeeBanglaHD.m3u8',
        quality: '720p',
      },
      {
        url: 'https://raw.githubusercontent.com/ahan443/vibe-tv/refs/heads/main/ZeeBanglaHD.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'ZeeBanglaCinema.in',
    name: 'Zee Bangla Cinema',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['movies', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://drk6xq0vhn.gpcdn.net/hls/zee_bangla_cinema_e7kn3tv8qp5lx2z.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'SonyAath.in',
    name: 'Sony Aath',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment', 'movies'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://drk6xq0vhn.gpcdn.net/hls/sony_c1kn7tv9qm3lx5w.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'Enterr10Bangla.in',
    name: 'Enterr10 Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment', 'movies'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://amg01448-samsungin-enterr10bangla-samsungin-ad-gg.amagi.tv/playlist/amg01448-samsungin-enterr10bangla-samsungin/playlist.m3u8',
        quality: '720p',
      },
      {
        url: 'https://live-bangla.akamaized.net/liveabr/playlist.m3u8',
        quality: '720p',
      },
    ],
  },
  {
    id: 'AakaashAath.in',
    name: 'Aakaash Aath',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/969/master.m3u8', quality: '576p' },
      {
        url: 'https://samitaorigin.tangotv.in/AAKASHAATH/SAMITAORIGIN/index.m3u8',
        quality: '576p',
      },
    ],
  },
  {
    id: 'RupasiBangla.in',
    name: 'Rupasi Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1039/master.m3u8', quality: '576p' },
      { url: 'https://mumt05.tangotv.in/87NeALx2RUPASIBANGLA/index.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'KhushbooBangla.in',
    name: 'Khushboo Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment', 'movies'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1473/master.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'SangeetBangla.in',
    name: 'Sangeet Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['music', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1143/master.m3u8', quality: '720p' },
      {
        url: 'https://mumt05.tangotv.in/87NeALx2SANGEETBANGLA/index.m3u8',
        quality: '576p',
      },
    ],
  },
  {
    id: 'DhoomMusic.in',
    name: 'Dhoom Music',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['music', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1456/master.m3u8', quality: '720p' },
      {
        url: 'https://da86m1sqpm3o0.cloudfront.net/28072023/smil:dhoom.smil/playlist.m3u8',
        quality: '576p',
      },
      {
        url: 'https://mumt06.tangotv.in/qYyB8fXVDHOOMMUSIC/index.m3u8',
        quality: '576p',
      },
    ],
  },
  {
    id: 'ABPAnanda.in',
    name: 'ABP Ananda',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://d2l4ar6y3mrs4k.cloudfront.net/live-streaming/ananda-livetv/master.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'News18Bangla.in',
    name: 'News18 Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://amg01448-samsungin-news18bangla-samsungin-ad-qy.amagi.tv/playlist/amg01448-samsungin-news18bangla-samsungin/playlist.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'Zee24Ghanta.in',
    name: 'Zee 24 Ghanta',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://d2dsoyvkr33m05.cloudfront.net/index_4.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'RepublicBangla.in',
    name: 'Republic Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/270/master.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'TV9Bangla.in',
    name: 'TV9 Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://dyjmyiv3bp2ez.cloudfront.net/pub-iotv9banaen8yq/liveabr/playlist.m3u8',
        quality: '720p',
      },
      {
        url: 'https://amg01106-amg01106c1-amgplt0747.playout.now3.amagi.tv/amg01106c1/hls.m3u8',
        quality: '1080p',
      },
    ],
  },
  {
    id: 'KolkataTV.in',
    name: 'Kolkata TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.ottlive.co.in/kolkatatv/index.m3u8', quality: '1080p' },
      {
        url: 'https://tvsen6.aynaott.com/kolkatatv/index.m3u8?e=1784102634&u=ee5437a7-c16b-4700-b317-a41b77d5cba9&token=7dd61eff112afc871fa5ff030faacde9',
        quality: '720p',
      },
    ],
  },
  {
    id: 'RPlusNews.in',
    name: 'R Plus News',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://thelegitpro.in/pntv/rplusnews24x7/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'RPlusGold.in',
    name: 'R Plus Gold',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/rplusgold/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'DDBangla.in',
    name: 'DD Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://d3qs3d2rkhfqrt.cloudfront.net/out/v1/7ff57cc9046b4c188b51a0d506f36e7f/index_3.m3u8',
        quality: '576p',
      },
      { url: 'https://cdn.pishow.tv/ott/live/37/master.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'DDTripura.in',
    name: 'DD Tripura',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['general'],
    logo: null,
    isFeatured: true,
    streams: [
      {
        url: 'https://d3qs3d2rkhfqrt.cloudfront.net/out/v1/52b998e9510d41c29ad2ceca8ea3d849/index.m3u8',
        quality: '576p',
      },
    ],
  },
  {
    id: 'DDSports.in',
    name: 'DD Sports HD',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['sports'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/1161/master.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'NewsLiveBangla.in',
    name: 'News Live Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://cdn.pishow.tv/ott/live/10003/master.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'CTVNAKDPlus.in',
    name: 'CTVN AKD Plus',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://live.legitpro.co.in/ctvnakdplus/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'TaraTV.in',
    name: 'Tara TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/taratv/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'SonarBangla.in',
    name: 'Sonar Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://samitaorigin.tangotv.in/SONARBANGLA/SAMITAORIGIN/index.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'NKTVBangla.in',
    name: 'NK TV Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://mumt05.tangotv.in/87NeALx2NKTVPLUSBANGLA/index.m3u8', quality: '576p' },
    ],
  },
  {
    id: 'KTVBangla.in',
    name: 'KTV Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/ktvbangla/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'FriendsTV.in',
    name: 'Friends TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.playontv.in/friendstv/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'GlobeTV.in',
    name: 'Globe TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://mumbai-edge.smartplaytv.in/GlobeTV/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'HeadlinesTripura.in',
    name: 'Headlines Tripura',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://distro.ottlive.co.in/headlinestripura/headlinestripura/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'HighNews.in',
    name: 'High News',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://highmedia.livebox.co.in/HIGHNEWShls/LIVE.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'RaatdinBangla.in',
    name: 'Raatdin Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.playontv.in/raatdinbangla/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'SristiTV.in',
    name: 'Sristi TV',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/sristitv/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: 'JTBSClassic.in',
    name: 'JTBS Classic',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['movies', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://jtbsclassic.dpdns.org/live.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'AkhonKolkata.in',
    name: 'Akhon Kolkata',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news', 'entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://server.playontv.in/ekhonkolkata/ekhonkolkata/index.m3u8', quality: '480p' },
    ],
  },
  {
    id: 'AnandaBarta.in',
    name: 'Ananda Barta',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://account19.livebox.co.in/Anandabarta2hls/live.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'OnkarNews.in',
    name: 'Onkar News',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['news'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/onkarnews/index.m3u8', quality: '720p' },
    ],
  },
  {
    id: 'UBangla.in',
    name: 'U Bangla',
    country: 'IN',
    countryName: 'India',
    countryFlag: '🇮🇳',
    categories: ['entertainment'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://stream.ottlive.co.in/ubangla/index.m3u8', quality: '720p' },
    ],
  },

  // --- International Live Channels ---
  {
    id: 'DWEnglish.de',
    name: 'DW English',
    country: 'DE',
    countryName: 'Germany',
    countryFlag: '🇩🇪',
    categories: ['news', 'documentary'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8', quality: '1080p' },
    ],
  },
  {
    id: '3sat.de',
    name: '3sat HD',
    country: 'DE',
    countryName: 'Germany',
    countryFlag: '🇩🇪',
    categories: ['culture', 'documentary'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://dash4.antik.sk/live/test_drei_sat_tizen/playlist.m3u8', quality: '1080p' },
    ],
  },
  {
    id: '6ter.fr',
    name: '6ter France',
    country: 'FR',
    countryName: 'France',
    countryFlag: '🇫🇷',
    categories: ['entertainment', 'general'],
    logo: null,
    isFeatured: true,
    streams: [
      { url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/6ter_fr/live.livx/playlist.m3u8', quality: '1080p' },
    ],
  },
];

const LS_FAVORITES = 'ssf_tv_favorites_v1';
const LS_RECENT = 'ssf_tv_recent_v1';
const LS_CUSTOM = 'ssf_tv_custom_v1';
const LS_LANG = 'ssf_tv_lang_v2';
const LS_CHANNEL_ORDER = 'ssf_tv_channel_order_v1';

function applyChannelOrder(list: TvChannel[], order: string[]): TvChannel[] {
  if (order.length === 0) return list;
  const orderMap = new Map<string, number>();
  order.forEach((id, idx) => orderMap.set(id, idx));
  return [...list].sort((a, b) => {
    const aIdx = orderMap.get(a.id);
    const bIdx = orderMap.get(b.id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return 0;
  });
}

const EXTRA_CATEGORIES = [
  'animation',
  'education',
  'lifestyle',
  'culture',
  'classic',
  'family',
  'travel',
  'cooking',
  'science',
  'outdoor',
  'general',
];

const QUICK_COUNTRIES = [
  { code: 'ALL', flag: '🌍', labelEn: 'Global', labelBn: 'সব দেশ' },
  { code: 'BD', flag: '🇧🇩', labelEn: 'Bangladesh', labelBn: 'বাংলাদেশ' },
  { code: 'IN', flag: '🇮🇳', labelEn: 'India', labelBn: 'ভারত' },
  { code: 'PK', flag: '🇵🇰', labelEn: 'Pakistan', labelBn: 'পাকিস্তান' },
  { code: 'US', flag: '🇺🇸', labelEn: 'USA', labelBn: 'আমেরিকা' },
  { code: 'GB', flag: '🇬🇧', labelEn: 'UK', labelBn: 'যুক্তরাজ্য' },
  { code: 'SA', flag: '🇸🇦', labelEn: 'Saudi', labelBn: 'সৌদি আরব' },
  { code: 'AE', flag: '🇦🇪', labelEn: 'UAE', labelBn: 'দুবাই' },
  { code: 'TR', flag: '🇹🇷', labelEn: 'Turkey', labelBn: 'তুরস্ক' },
  { code: 'CA', flag: '🇨🇦', labelEn: 'Canada', labelBn: 'কানাডা' },
];

function loadStoredArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function getDaysLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
}

function formatTrialCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(LS_LANG);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // In-memory session token (never stored in localStorage/sessionStorage)
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const [trialError, setTrialError] = useState<string | null>(null);
  const [trialExpiredNotice, setTrialExpiredNotice] = useState(false);
  const [trialRemainingSec, setTrialRemainingSec] = useState<number>(0);

  const [channels, setChannels] = useState<TvChannel[]>(() =>
    VERIFIED_PRIORITY_CHANNELS.map((c) => ({ ...c, streams: [] })),
  );
  const [countries, setCountries] = useState<CountrySummary[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<CategorySummary[]>([]);
  const [totalCatalogChannels, setTotalCatalogChannels] = useState<number>(
    VERIFIED_PRIORITY_CHANNELS.length,
  );
  const [totalFiltered, setTotalFiltered] = useState<number>(VERIFIED_PRIORITY_CHANNELS.length);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedCountry, setSelectedCountry] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('country')?.toUpperCase() || 'ALL';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'catalog' | 'favorites'>('catalog');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [favorites, setFavorites] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_FAVORITES).map((c) => (c.isCustom ? c : { ...c, streams: [] })),
  );
  const [recentChannels, setRecentChannels] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_RECENT).map((c) => (c.isCustom ? c : { ...c, streams: [] })),
  );
  const [customChannels, setCustomChannels] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_CUSTOM),
  );
  const [channelOrder, setChannelOrder] = useState<string[]>(() =>
    loadStoredArray<string>(LS_CHANNEL_ORDER).filter((id) => typeof id === 'string'),
  );
  const [reorderMode, setReorderMode] = useState(false);
  const [editingPosId, setEditingPosId] = useState<string | null>(null);
  const [posInput, setPosInput] = useState('');
  const [draggedChannelId, setDraggedChannelId] = useState<string | null>(null);
  const [dragOverChannelId, setDragOverChannelId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);

  const [activeChannel, setActiveChannel] = useState<TvChannel | null>(() => {
    const localOrder = loadStoredArray<string>(LS_CHANNEL_ORDER).filter(
      (id) => typeof id === 'string',
    );
    const ordered = applyChannelOrder(VERIFIED_PRIORITY_CHANNELS, localOrder);
    return ordered[0] ? { ...ordered[0], streams: [] } : null;
  });

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadPlatform, setDownloadPlatform] = useState<DevicePlatform | null>(null);
  const openDownload = (platform?: DevicePlatform) => {
    setDownloadPlatform(platform ?? null);
    setDownloadOpen(true);
  };
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [catalogReloadTick, setCatalogReloadTick] = useState(0);
  const userManuallySelectedRef = useRef(false);

  const brandName = appSettings?.brandName || '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥';
  const brandLogoUrl = appSettings?.brandLogoUrl || '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg';
  const rawTagline = (appSettings?.tagline || '').trim();
  const brandTagline =
    rawTagline && !(lang === 'en' && rawTagline === 'বিশ্বব্যাপী লাইভ টিভি নেটওয়ার্ক')
      ? rawTagline
      : lang === 'en'
        ? 'Global Live TV Network'
        : t.freeForever;

  const pwa = usePWAInstall();

  const fetchAppSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/app-settings', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { settings: AppSettings };
        setAppSettings(data.settings);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void fetchAppSettings();
    void loadPublicCloudConfig().then((cloud) => {
      if (cloud.settings) {
        setAppSettings((prev) => prev ?? cloud.settings);
      }
      if (cloud.channelOrder && cloud.channelOrder.length > 0) {
        setChannelOrder((prev) => (prev.length > 0 ? prev : cloud.channelOrder!));
      }
    });
  }, [fetchAppSettings]);

  // Apply live theme preset, custom colors, font scale, and document title
  useEffect(() => {
    const root = document.documentElement;
    const preset = appSettings?.themePreset || 'midnight';
    const fontScale = appSettings?.fontScale || 'large';
    root.setAttribute('data-theme', preset);
    root.setAttribute('data-font-scale', fontScale);
    if (appSettings?.bgColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.bgColorHex)) {
      root.style.setProperty('--app-bg-base', appSettings.bgColorHex);
      root.style.setProperty(
        '--app-bg-gradient',
        `radial-gradient(circle at 12% 8%, rgba(255,255,255,0.08), transparent 40%), linear-gradient(160deg, ${appSettings.bgColorHex} 0%, #090d1a 100%)`,
      );
    } else {
      root.style.removeProperty('--app-bg-base');
      root.style.removeProperty('--app-bg-gradient');
    }
    if (appSettings?.accentColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.accentColorHex)) {
      root.style.setProperty('--app-accent', appSettings.accentColorHex);
    } else {
      root.style.removeProperty('--app-accent');
    }
    document.title = brandName;

    const defaultLogoPath = '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg';
    const isCustomLogo = Boolean(brandLogoUrl && brandLogoUrl !== defaultLogoPath);
    const iconLinks = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    iconLinks.forEach((link) => {
      if (isCustomLogo) {
        link.href = brandLogoUrl;
        if (brandLogoUrl.startsWith('data:image/')) {
          const match = /^data:(image\/[a-zA-Z0-9.+-]+);/.exec(brandLogoUrl);
          if (match) link.type = match[1];
        }
      } else {
        link.type = 'image/png';
        link.href = link.sizes.toString() === '32x32' ? '/favicon-32x32.png?v=3' : '/pwa-192x192.png?v=3';
      }
    });
    const appleTouchIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleTouchIcon) {
      appleTouchIcon.href = isCustomLogo ? brandLogoUrl : '/apple-touch-icon.png?v=3';
    }
  }, [appSettings, brandName, brandLogoUrl]);

  // Sync language preference
  useEffect(() => {
    try {
      localStorage.setItem(LS_LANG, lang);
    } catch {
      // Ignore storage errors
    }
    document.documentElement.lang = lang;
  }, [lang]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Persist favorites, recent, custom (channel metadata only, never stale stream URLs or tokens)
  useEffect(() => {
    try {
      const stripped = favorites.map((c) => (c.isCustom ? c : { ...c, streams: [] }));
      localStorage.setItem(LS_FAVORITES, JSON.stringify(stripped));
    } catch {
      // Ignore
    }
  }, [favorites]);

  useEffect(() => {
    try {
      const stripped = recentChannels.map((c) => (c.isCustom ? c : { ...c, streams: [] }));
      localStorage.setItem(LS_RECENT, JSON.stringify(stripped));
    } catch {
      // Ignore
    }
  }, [recentChannels]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CUSTOM, JSON.stringify(customChannels));
    } catch {
      // Ignore
    }
  }, [customChannels]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CHANNEL_ORDER, JSON.stringify(channelOrder));
    } catch {
      // Ignore
    }
  }, [channelOrder]);

  const autoLoginAttemptedRef = useRef(false);
  const explicitLogoutRef = useRef(false);
  const authSessionRef = useRef<AuthSession | null>(authSession);
  authSessionRef.current = authSession;

  const handleSessionExpired = useCallback(() => {
    const prevRole = authSessionRef.current?.role;
    clearAuthToken();
    setAuthSession(null);
    setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
    setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
    if (prevRole === 'device') {
      setExpiredNotice(false);
      setTrialExpiredNotice(false);
      return;
    }
    if (prevRole === 'trial') {
      setExpiredNotice(false);
      setTrialExpiredNotice(true);
      setTrialError(null);
      return;
    }
    setExpiredNotice(true);
    setSubModalOpen(true);
  }, []);

  const handleLogout = useCallback(() => {
    explicitLogoutRef.current = true;
    clearAuthToken();
    void signOutCloudAdmin().catch(() => {
      // Ignore sign-out errors
    });
    setAuthSession(null);
    setExpiredNotice(false);
    setTrialError(null);
    setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
    setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
  }, []);

  const handleAuthenticated = useCallback((session: AuthSession) => {
    explicitLogoutRef.current = false;
    if (session.token) {
      saveAuthToken(session.token);
    }
    if (session.role === 'device' && session.deviceMac) {
      saveDeviceMac(session.deviceMac);
    }
    setAuthSession(session);
    setExpiredNotice(false);
    setTrialError(null);
    if (session.role === 'trial') {
      setTrialExpiredNotice(false);
      setTrialRemainingSec(Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000)));
    } else {
      setTrialExpiredNotice(false);
    }
  }, []);

  const refreshAdminSessionViaGoogle = useCallback(async (forceRefreshToken = false): Promise<AuthSession | null> => {
    if (!isVerifiedGoogleUser(auth.currentUser)) return null;
    try {
      const idToken = await getFreshIdToken(forceRefreshToken);
      if (!idToken) return null;
      const res = await fetch('/api/admin/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!res.ok) return null;
      const session = (await res.json()) as AuthSession;
      if (session && session.token && session.role === 'admin') {
        handleAuthenticated(session);
        return session;
      }
      return null;
    } catch {
      return null;
    }
  }, [handleAuthenticated]);

  const handleStartTrial = useCallback(async () => {
    if (startingTrial) return;
    setStartingTrial(true);
    setTrialError(null);
    setTrialExpiredNotice(false);
    try {
      const res = await fetch('/api/auth/trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (body.error === 'trial_already_used') {
          setTrialError(t.trialAlreadyUsed);
        } else {
          setTrialError(t.trialFailed);
        }
        return;
      }
      const session = (await res.json()) as AuthSession;
      if (session && session.token) {
        handleAuthenticated(session);
      } else {
        setTrialError(t.trialFailed);
      }
    } catch {
      setTrialError(t.trialFailed);
    } finally {
      setStartingTrial(false);
    }
  }, [startingTrial, t.trialAlreadyUsed, t.trialFailed, handleAuthenticated]);

  // Restore saved Admin / Device session first, automatically re-authenticate via persisted Google Admin, or unlock with manual MAC Address
  useEffect(() => {
    if (autoLoginAttemptedRef.current || authSession) return;
    autoLoginAttemptedRef.current = true;

    const tryManualMacUnlock = () => {
      const mac = getSavedDeviceMac();
      if (!mac) return;
      fetch('/api/auth/device-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mac }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<AuthSession>) : null))
        .then((session) => {
          if (session && session.token) {
            handleAuthenticated(session);
          }
        })
        .catch(() => {
          // Ignore silent unlock network failures
        });
    };

    const savedToken = getSavedAuthToken();
    if (savedToken) {
      fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${savedToken}` },
      })
        .then(async (res) => {
          if (res.status === 401) {
            // If server restarted and rotated session secret, silently re-issue Admin session via persisted Google auth
            const restoredAdmin = await refreshAdminSessionViaGoogle(true);
            if (restoredAdmin) return null;
            clearAuthToken();
            tryManualMacUnlock();
            return null;
          }
          return res.ok ? (res.json() as Promise<AuthSession>) : null;
        })
        .then((session) => {
          if (session && session.token) {
            handleAuthenticated(session);
          }
        })
        .catch(() => {
          // Keep saved token on transient offline errors
        });
      return;
    }

    tryManualMacUnlock();
  }, [authSession, handleAuthenticated, refreshAdminSessionViaGoogle]);

  // Keep Admin Panel permanently signed in whenever a verified authorized Gmail is persisted in Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (explicitLogoutRef.current) return;
      if (!isVerifiedGoogleUser(fbUser)) return;
      if (authSessionRef.current?.role === 'admin') return;
      void refreshAdminSessionViaGoogle(false);
    });
    return unsub;
  }, [refreshAdminSessionViaGoogle]);

  // Handle redirect return from official bKash Tokenized Checkout callback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payState = params.get('payment');
    if (!payState) return;
    const orderId = params.get('orderId') || '';
    const phone = params.get('phone') || '';

    // Clean URL immediately so refreshing doesn't replay the callback check
    params.delete('payment');
    params.delete('orderId');
    params.delete('phone');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);

    if (payState === 'success' && orderId && phone) {
      fetch(`/api/payments/status/${encodeURIComponent(orderId)}?phone=${encodeURIComponent(phone)}`, {
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((st: { status?: string } | null) => {
          if (st?.status === 'approved') {
            return fetch('/api/auth/subscriber-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ phone }),
            }).then((lr) => (lr.ok ? (lr.json() as Promise<AuthSession>) : null));
          }
          setSubModalOpen(true);
          return null;
        })
        .then((session) => {
          if (session && session.token) {
            handleAuthenticated(session);
            setSubModalOpen(false);
          }
        })
        .catch(() => {
          setSubModalOpen(true);
        });
    } else if (payState === 'failed') {
      setSubModalOpen(true);
    }
  }, [handleAuthenticated]);

  // Live 1-second countdown and automatic lock-out when the 5-minute free trial ends
  useEffect(() => {
    if (authSession?.role !== 'trial') {
      setTrialRemainingSec(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((authSession.expiresAt - Date.now()) / 1000);
      if (remaining <= 0) {
        setTrialRemainingSec(0);
        handleSessionExpired();
        return;
      }
      setTrialRemainingSec(remaining);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [authSession, handleSessionExpired]);

  // Periodically check live expiry/revocation for active subscribers and trusted devices
  useEffect(() => {
    if (!authSession || (authSession.role !== 'subscriber' && authSession.role !== 'device')) {
      return;
    }
    const interval = setInterval(() => {
      fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${authSession.token}` },
      })
        .then((res) => {
          if (res.status === 401) {
            handleSessionExpired();
          }
        })
        .catch(() => {
          // Ignore transient network hiccups
        });
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [authSession, handleSessionExpired]);

  // Refresh deep-linked channel once authenticated (only when explicit ?channel= URL param is provided)
  useEffect(() => {
    if (!authSession) return;
    const params = new URLSearchParams(window.location.search);
    const channelId = params.get('channel');
    if (!channelId) return;
    userManuallySelectedRef.current = true;

    fetch(`/api/channel/${encodeURIComponent(channelId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${authSession.token}` },
    })
      .then((r) => {
        if (r.status === 401) {
          handleSessionExpired();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data: TvChannel | null) => {
        if (data && data.streams.length > 0) {
          setActiveChannel(data);
        }
      })
      .catch(() => {
        // Keep current channel
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession]);

  // Fetch catalog when filters/page/authSession change
  useEffect(() => {
    if (viewMode === 'favorites') {
      setLoadingCatalog(false);
      return;
    }

    let cancelled = false;
    const isFirstPage = page === 1;
    if (isFirstPage) {
      setLoadingCatalog(true);
    } else {
      setLoadingMore(true);
    }

    const params = new URLSearchParams({
      country: selectedCountry,
      category: selectedCategory,
      q: debouncedSearch,
      page: String(page),
      limit: '48',
    });

    const headers: HeadersInit = authSession
      ? { Authorization: `Bearer ${authSession.token}` }
      : {};

    fetch(`/api/catalog?${params.toString()}`, { cache: 'no-store', headers })
      .then((res) => {
        if (!res.ok) throw new Error('Catalog request failed');
        return res.json() as Promise<CatalogResponse>;
      })
      .then((data) => {
        if (cancelled) return;
        setCountries(data.countries);
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setCatalogCategories(data.categories);
        }
        setTotalCatalogChannels(data.totalCatalogChannels);
        setTotalFiltered(data.total);
        setHasMore(data.hasMore);
        const serverOrder = Array.isArray(data.channelOrder) ? data.channelOrder : [];
        if (serverOrder.length > 0) {
          setChannelOrder(serverOrder);
        }

        if (isFirstPage) {
          setChannels(data.channels);
          const isUnfilteredCatalog =
            viewMode === 'catalog' &&
            selectedCountry === 'ALL' &&
            (!selectedCategory || selectedCategory === 'ALL') &&
            !debouncedSearch;
          const localStoredOrder = loadStoredArray<string>(LS_CHANNEL_ORDER).filter(
            (id) => typeof id === 'string',
          );
          const effectiveOrder = serverOrder.length > 0 ? serverOrder : localStoredOrder;
          const orderedFirstPage = applyChannelOrder(data.channels, effectiveOrder);
          const first = orderedFirstPage[0];
          const explicitDeepLink = Boolean(new URLSearchParams(window.location.search).get('channel'));

          if (orderedFirstPage.length > 0) {
            const isSameStreamList = (a: TvChannel, b: TvChannel) =>
              a.id === b.id &&
              a.streams.length === b.streams.length &&
              a.streams.every((s, idx) => s.url === b.streams[idx]?.url);

            if (isUnfilteredCatalog && !userManuallySelectedRef.current && !explicitDeepLink) {
              const targetId = effectiveOrder[0];
              if (targetId && authSession && data.streamsAuthorized && first?.id !== targetId) {
                // Custom #1 channel is outside page 1 — fetch it directly so it auto-plays on startup
                fetch(`/api/channel/${encodeURIComponent(targetId)}`, {
                  cache: 'no-store',
                  headers: { Authorization: `Bearer ${authSession.token}` },
                })
                  .then((r) => (r.ok ? (r.json() as Promise<TvChannel>) : null))
                  .then((fresh) => {
                    if (cancelled) return;
                    if (fresh && fresh.streams.length > 0) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, fresh) ? prev : fresh,
                      );
                    } else if (first) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, first) ? prev : first,
                      );
                    }
                  })
                  .catch(() => {
                    if (!cancelled && first) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, first) ? prev : first,
                      );
                    }
                  });
              } else if (first) {
                setActiveChannel((prev) => (prev && isSameStreamList(prev, first) ? prev : first));
              }
            } else if (authSession && data.streamsAuthorized) {
              setActiveChannel((prev) => {
                if (!prev) return first;
                if (prev.isCustom) return prev;
                const match = data.channels.find((c) => c.id === prev.id);
                if (match && match.streams.length > 0) {
                  return isSameStreamList(prev, match) ? prev : match;
                }
                if (prev.streams.length === 0) return first;
                return prev;
              });
            }
          }
        } else {
          setChannels((prev) => {
            const seen = new Set(prev.map((c) => c.id));
            const next = data.channels.filter((c) => !seen.has(c.id));
            return [...prev, ...next];
          });
        }
      })
      .catch(() => {
        if (!cancelled && isFirstPage) {
          setChannels(
            VERIFIED_PRIORITY_CHANNELS.map((c) => (authSession ? c : { ...c, streams: [] })),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCatalog(false);
          setLoadingMore(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCountry, selectedCategory, debouncedSearch, page, viewMode, authSession, catalogReloadTick]);

  const selectChannel = useCallback(
    (channel: TvChannel) => {
      userManuallySelectedRef.current = true;
      if (!authSession) {
        setActiveChannel(channel);
        setSubModalOpen(true);
        return;
      }

      if (!channel.isCustom) {
        fetch(`/api/channel/${encodeURIComponent(channel.id)}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${authSession.token}` },
        })
          .then((r) => {
            if (r.status === 401) {
              handleSessionExpired();
              return null;
            }
            return r.ok ? (r.json() as Promise<TvChannel>) : null;
          })
          .then((fresh) => {
            if (fresh && fresh.streams.length > 0) {
              setActiveChannel(fresh);
            } else if (channel.streams.length > 0) {
              setActiveChannel(channel);
            }
          })
          .catch(() => {
            if (channel.streams.length > 0) {
              setActiveChannel(channel);
            }
          });
      } else {
        setActiveChannel(channel);
      }

      const metaOnly = channel.isCustom ? channel : { ...channel, streams: [] };
      setRecentChannels((prev) => {
        const filtered = prev.filter((c) => c.id !== channel.id);
        return [metaOnly, ...filtered].slice(0, 12);
      });

      if (!channel.isCustom) {
        const url = new URL(window.location.href);
        url.searchParams.set('channel', channel.id);
        if (channel.country) {
          url.searchParams.set('country', channel.country);
        }
        window.history.replaceState({}, '', url.toString());
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [authSession, handleSessionExpired],
  );

  const favoriteIds = useMemo(() => new Set(favorites.map((c) => c.id)), [favorites]);

  const toggleFavorite = useCallback((channel: TvChannel) => {
    setFavorites((prev) => {
      const exists = prev.some((c) => c.id === channel.id);
      if (exists) {
        return prev.filter((c) => c.id !== channel.id);
      }
      const metaOnly = channel.isCustom ? channel : { ...channel, streams: [] };
      return [metaOnly, ...prev];
    });
  }, []);

  const displayedChannels = useMemo(() => {
    if (viewMode === 'favorites') {
      const q = debouncedSearch.toLowerCase();
      return favorites.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.countryName.toLowerCase().includes(q),
      );
    }

    const matchingCustom =
      page === 1 && (selectedCountry === 'ALL' || selectedCountry === 'CUSTOM')
        ? customChannels.filter((c) => {
            const matchesCat =
              selectedCategory === 'ALL' || c.categories.includes(selectedCategory);
            const q = debouncedSearch.toLowerCase();
            const matchesSearch =
              !q || c.name.toLowerCase().includes(q) || c.countryName.toLowerCase().includes(q);
            return matchesCat && matchesSearch;
          })
        : [];

    return applyChannelOrder([...matchingCustom, ...channels], channelOrder);
  }, [
    viewMode,
    favorites,
    debouncedSearch,
    page,
    selectedCountry,
    selectedCategory,
    customChannels,
    channels,
    channelOrder,
  ]);

  const showOrderToast = useCallback((msg: string) => {
    setOrderNotice(msg);
    setTimeout(() => {
      setOrderNotice((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const persistOrderToServer = useCallback(
    async (nextOrder: string[]) => {
      if (authSession?.role !== 'admin' || !authSession.token) {
        showOrderToast(
          lang === 'bn' ? 'এই ডিভাইসে সাজানো হয়েছে' : 'Saved on this device',
        );
        return;
      }
      setSavingOrder(true);
      try {
        const res = await fetch('/api/admin/channel-order', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authSession.token}`,
          },
          body: JSON.stringify({ order: nextOrder }),
        });
        if (res.status === 401) {
          handleSessionExpired();
          return;
        }
        if (res.ok) {
          showOrderToast(
            lang === 'bn' ? 'সব ডিভাইসে সেভ হয়েছে' : 'Saved for all devices',
          );
        }
      } catch {
        // Local order already saved
      } finally {
        setSavingOrder(false);
      }
    },
    [authSession, handleSessionExpired, lang, showOrderToast],
  );

  const moveChannelToIndex = useCallback(
    (channelId: string, rawTargetIndex: number) => {
      const currentIds = displayedChannels.map((c) => c.id);
      const fromIdx = currentIds.indexOf(channelId);
      if (fromIdx === -1 || currentIds.length < 2) return;
      const toIdx = Math.max(0, Math.min(currentIds.length - 1, rawTargetIndex));
      if (fromIdx === toIdx) return;

      if (viewMode === 'favorites') {
        setFavorites((prev) => {
          const next = [...prev];
          const src = next.findIndex((c) => c.id === channelId);
          if (src === -1) return prev;
          const [moved] = next.splice(src, 1);
          const targetChannelId = currentIds[toIdx];
          let dst = next.findIndex((c) => c.id === targetChannelId);
          if (dst === -1) {
            dst = toIdx >= currentIds.length - 1 ? next.length : 0;
          } else if (toIdx > fromIdx) {
            dst += 1;
          }
          next.splice(dst, 0, moved);
          return next;
        });
        showOrderToast(lang === 'bn' ? 'পছন্দের তালিকা আপডেট হয়েছে' : 'Favorites reordered');
        return;
      }

      const reorderedVisible = [...currentIds];
      const [movedId] = reorderedVisible.splice(fromIdx, 1);
      reorderedVisible.splice(toIdx, 0, movedId);

      // Keep any previously ordered IDs not currently on screen after the visible reordered slice
      const visibleSet = new Set(reorderedVisible);
      const preservedOthers = channelOrder.filter((id) => !visibleSet.has(id));
      const nextOrder = [...reorderedVisible, ...preservedOthers].slice(0, 500);

      setChannelOrder(nextOrder);
      void persistOrderToServer(nextOrder);
      if (toIdx === 0) {
        const movedChannel = displayedChannels.find((c) => c.id === movedId);
        if (movedChannel) {
          userManuallySelectedRef.current = false;
          // Clear any stale ?channel= URL param so refreshing opens the new #1 channel automatically
          const cleanUrl = new URL(window.location.href);
          if (cleanUrl.searchParams.has('channel') || cleanUrl.searchParams.has('country')) {
            cleanUrl.searchParams.delete('channel');
            cleanUrl.searchParams.delete('country');
            window.history.replaceState({}, '', cleanUrl.toString());
          }
          if (authSession && !movedChannel.isCustom && movedChannel.streams.length === 0) {
            fetch(`/api/channel/${encodeURIComponent(movedChannel.id)}`, {
              cache: 'no-store',
              headers: { Authorization: `Bearer ${authSession.token}` },
            })
              .then((r) => (r.ok ? (r.json() as Promise<TvChannel>) : null))
              .then((fresh) => {
                if (fresh && fresh.streams.length > 0) {
                  setActiveChannel(fresh);
                } else {
                  setActiveChannel(movedChannel);
                }
              })
              .catch(() => setActiveChannel(movedChannel));
          } else {
            setActiveChannel(movedChannel);
          }
          showOrderToast(
            lang === 'bn'
              ? `"${movedChannel.name}" এখন #১ — অ্যাপ খুললেই এটি চালু হবে!`
              : `"${movedChannel.name}" is now #1 — auto-plays on launch!`,
          );
        }
      }
    },
    [displayedChannels, viewMode, channelOrder, authSession, persistOrderToServer, showOrderToast, lang],
  );

  const handleResetOrder = useCallback(() => {
    setChannelOrder([]);
    setEditingPosId(null);
    void persistOrderToServer([]);
    showOrderToast(lang === 'bn' ? 'ডিফল্ট ক্রমে ফিরে গেছে' : 'Order reset to default');
  }, [persistOrderToServer, showOrderToast, lang]);

  const commitPositionJump = useCallback(
    (channelId: string) => {
      const num = parseInt(posInput, 10);
      if (Number.isFinite(num)) {
        moveChannelToIndex(channelId, num - 1);
      }
      setEditingPosId(null);
      setPosInput('');
    },
    [posInput, moveChannelToIndex],
  );

  const activeIndex = useMemo(
    () => (activeChannel ? displayedChannels.findIndex((c) => c.id === activeChannel.id) : -1),
    [displayedChannels, activeChannel],
  );

  const handlePrevChannel = () => {
    if (displayedChannels.length === 0) return;
    if (activeIndex > 0) {
      selectChannel(displayedChannels[activeIndex - 1]);
    } else {
      selectChannel(displayedChannels[displayedChannels.length - 1]);
    }
  };

  const handleNextChannel = () => {
    if (displayedChannels.length === 0) return;
    if (activeIndex >= 0 && activeIndex + 1 < displayedChannels.length) {
      selectChannel(displayedChannels[activeIndex + 1]);
    } else {
      selectChannel(displayedChannels[0]);
    }
  };

  const handleSelectChannelByNumber = (num: number): boolean => {
    const idx = Math.floor(num) - 1;
    if (idx >= 0 && idx < displayedChannels.length) {
      selectChannel(displayedChannels[idx]);
      return true;
    }
    return false;
  };

  const getChannelNameByNumber = (num: number): string | null => {
    const idx = Math.floor(num) - 1;
    if (idx >= 0 && idx < displayedChannels.length) {
      return displayedChannels[idx].name;
    }
    return null;
  };

  const resetFilters = () => {
    setViewMode('catalog');
    setSelectedCountry('ALL');
    setSelectedCategory('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const applyQuickNav = (
    mode: 'all' | 'bd' | 'sports' | 'news' | 'favorites',
  ) => {
    setPage(1);
    if (mode === 'all') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('ALL');
    } else if (mode === 'bd') {
      setViewMode('catalog');
      setSelectedCountry('BD');
      setSelectedCategory('ALL');
    } else if (mode === 'sports') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('sports');
    } else if (mode === 'news') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('news');
    } else if (mode === 'favorites') {
      setViewMode('favorites');
    }
  };

  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of catalogCategories) {
      map.set(c.id.toLowerCase(), c.count);
    }
    return map;
  }, [catalogCategories]);

  const selectHub = (hubId: string) => {
    setPage(1);
    setSearchInput('');
    setDebouncedSearch('');
    if (hubId === 'favorites') {
      setViewMode('favorites');
      return;
    }
    setViewMode('catalog');
    setSelectedCountry('ALL');
    setSelectedCategory(hubId);
  };

  const scrollToDirectory = () => {
    document.getElementById('channel-directory')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const hubPrimaryItems = [
    {
      id: 'ALL',
      label: lang === 'bn' ? 'সব লাইভ চ্যানেল' : 'ALL LIVE CHANNEL',
      sub: lang === 'bn' ? 'সকল দেশের টিভি' : 'Global Live TV',
      count: totalCatalogChannels,
      Icon: Tv,
      activeClass: 'from-amber-400 via-orange-400 to-amber-500 border-amber-300 text-slate-950 shadow-lg shadow-amber-500/30',
      idleClass: 'from-amber-500/20 via-orange-500/15 to-[#151a27] border-amber-400/35 hover:border-amber-400/70 text-amber-50',
      iconIdleClass: 'bg-amber-500/25 text-amber-300',
    },
    {
      id: 'sports',
      label: lang === 'bn' ? 'লাইভ স্পোর্টস' : 'LIVE SPORTS',
      sub: lang === 'bn' ? 'ক্রিকেট, ফুটবল ও খেলা' : 'Live Matches & Sports',
      count: categoryCountMap.get('sports') ?? 0,
      Icon: Trophy,
      activeClass: 'from-emerald-400 via-teal-400 to-emerald-500 border-emerald-300 text-slate-950 shadow-lg shadow-emerald-500/30',
      idleClass: 'from-emerald-500/20 via-teal-500/15 to-[#151a27] border-emerald-400/35 hover:border-emerald-400/70 text-emerald-50',
      iconIdleClass: 'bg-emerald-500/25 text-emerald-300',
    },
    {
      id: 'movies',
      label: lang === 'bn' ? 'সিনেমা / মুভি' : 'MOVIE',
      sub: lang === 'bn' ? 'বাংলা, হিন্দি ও হলিউড' : 'Cinema & Blockbusters',
      count: categoryCountMap.get('movies') ?? 0,
      Icon: Film,
      activeClass: 'from-rose-400 via-red-400 to-pink-500 border-rose-300 text-slate-950 shadow-lg shadow-rose-500/30',
      idleClass: 'from-rose-500/20 via-red-500/15 to-[#151a27] border-rose-400/35 hover:border-rose-400/70 text-rose-50',
      iconIdleClass: 'bg-rose-500/25 text-rose-300',
    },
  ];

  const hubSecondaryItems = [
    {
      id: 'series',
      label: lang === 'bn' ? 'নাটক ও সিরিজ' : 'SERIES',
      count: categoryCountMap.get('series') ?? 0,
      Icon: Clapperboard,
      accent: 'text-violet-300 bg-violet-500/20',
      activeRing: 'bg-violet-500 border-violet-300 text-slate-950',
    },
    {
      id: 'kids',
      label: lang === 'bn' ? 'কার্টুন ও কিডস' : 'KIDS',
      count: categoryCountMap.get('kids') ?? 0,
      Icon: Smile,
      accent: 'text-sky-300 bg-sky-500/20',
      activeRing: 'bg-sky-400 border-sky-200 text-slate-950',
    },
    {
      id: 'news',
      label: lang === 'bn' ? 'লাইভ নিউজ' : 'NEWS',
      count: categoryCountMap.get('news') ?? 0,
      Icon: Newspaper,
      accent: 'text-blue-300 bg-blue-500/20',
      activeRing: 'bg-blue-400 border-blue-200 text-slate-950',
    },
    {
      id: 'music',
      label: lang === 'bn' ? 'মিউজিক' : 'MUSIC',
      count: categoryCountMap.get('music') ?? 0,
      Icon: Music,
      accent: 'text-fuchsia-300 bg-fuchsia-500/20',
      activeRing: 'bg-fuchsia-400 border-fuchsia-200 text-slate-950',
    },
    {
      id: 'comedy',
      label: lang === 'bn' ? 'কমেডি' : 'COMEDY',
      count: categoryCountMap.get('comedy') ?? 0,
      Icon: Laugh,
      accent: 'text-yellow-300 bg-yellow-500/20',
      activeRing: 'bg-yellow-400 border-yellow-200 text-slate-950',
    },
    {
      id: 'documentary',
      label: lang === 'bn' ? 'ডকুমেন্টারি' : 'DOCUMENTARY',
      count: categoryCountMap.get('documentary') ?? 0,
      Icon: Compass,
      accent: 'text-teal-300 bg-teal-500/20',
      activeRing: 'bg-teal-400 border-teal-200 text-slate-950',
    },
    {
      id: 'religious',
      label: lang === 'bn' ? 'ইসলামিক' : 'ISLAMIC',
      count: categoryCountMap.get('religious') ?? 0,
      Icon: Moon,
      accent: 'text-emerald-300 bg-emerald-500/20',
      activeRing: 'bg-emerald-400 border-emerald-200 text-slate-950',
    },
    {
      id: 'entertainment',
      label: lang === 'bn' ? 'বিনোদন' : 'ENTERTAINMENT',
      count: categoryCountMap.get('entertainment') ?? 0,
      Icon: Sparkles,
      accent: 'text-orange-300 bg-orange-500/20',
      activeRing: 'bg-orange-400 border-orange-200 text-slate-950',
    },
    {
      id: 'favorites',
      label: lang === 'bn' ? 'পছন্দ' : 'FAVORITES',
      count: favorites.length,
      Icon: Heart,
      accent: 'text-pink-300 bg-pink-500/20',
      activeRing: 'bg-pink-400 border-pink-200 text-slate-950',
    },
  ];

  const activeCategoryLabel =
    viewMode === 'favorites'
      ? lang === 'bn'
        ? 'পছন্দের তালিকা'
        : 'FAVORITES'
      : selectedCategory === 'ALL'
        ? lang === 'bn'
          ? 'সব লাইভ চ্যানেল'
          : 'ALL LIVE CHANNEL'
        : selectedCategory === 'sports'
          ? lang === 'bn'
            ? 'লাইভ স্পোর্টস'
            : 'LIVE SPORTS'
          : selectedCategory === 'movies'
            ? lang === 'bn'
              ? 'সিনেমা / মুভি'
              : 'MOVIE'
            : (t.categories[selectedCategory] ?? selectedCategory.toUpperCase());

  const activeNavKey =
    viewMode === 'favorites'
      ? 'favorites'
      : selectedCountry === 'BD' && selectedCategory === 'ALL'
        ? 'bd'
        : selectedCountry === 'ALL' && selectedCategory === 'sports'
          ? 'sports'
          : selectedCountry === 'ALL' && selectedCategory === 'news'
            ? 'news'
            : selectedCountry === 'ALL' && selectedCategory === 'ALL'
              ? 'all'
              : 'custom';

  const activeCountryObj = countries.find((c) => c.code === selectedCountry);

  const openSubscribe = (_tab: 'login' | 'plans' = 'plans') => {
    setSubModalOpen(true);
  };

  const hasCustomSolidBg = Boolean(
    appSettings?.bgColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.bgColorHex),
  );

  return (
    <div className="relative min-h-screen app-shell-bg text-slate-100 flex flex-col overflow-x-clip">
      {/* Bright Colorful Rose, Flower & Tropical Fruit Background Layer */}
      {!hasCustomSolidBg && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
        >
          <img
            src={floralFruitBg}
            alt=""
            className="w-full h-full object-cover object-center opacity-100"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#120d26]/40 via-[#0e1026]/32 to-[#0b1024]/48" />
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-[68px] app-surface-header backdrop-blur-md border-b border-white/15 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            resetFilters();
          }}
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-[13px] leading-tight sm:text-lg sm:leading-normal font-bold tracking-tight text-white min-w-0 shrink"
        >
          <img
            src={brandLogoUrl}
            alt={brandName}
            className="w-9 h-9 rounded-xl object-cover border-2 border-amber-400/60 shadow-md shrink-0"
          />
          <span className="line-clamp-2 sm:line-clamp-1 sm:truncate">{brandName}</span>
        </a>

        {/* Zone 2: 5 Concise Single-Line Text Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => applyQuickNav('all')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeNavKey === 'all'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {t.navAll}
          </button>
          <button
            type="button"
            onClick={() => applyQuickNav('bd')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeNavKey === 'bd'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {t.navBangladesh}
          </button>
          <button
            type="button"
            onClick={() => applyQuickNav('sports')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeNavKey === 'sports'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {t.navSports}
          </button>
          <button
            type="button"
            onClick={() => applyQuickNav('news')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeNavKey === 'news'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {t.navNews}
          </button>
          <button
            type="button"
            onClick={() => openSubscribe('plans')}
            className="py-1 border-b-2 border-transparent text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
          >
            {t.navPlans}
          </button>
        </nav>

        {/* Zone 3: 1 Primary CTA Action — Direct App Download */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => openDownload()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-xs sm:text-sm font-bold shadow-md shadow-amber-500/20 transition-all whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{t.downloadApp}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Container */}
      <div className="relative z-10 flex-1 flex min-w-0">
        {/* Persistent Country Sidebar */}
        <CountrySidebar
          countries={countries}
          selectedCountry={selectedCountry}
          totalChannels={totalCatalogChannels}
          onSelectCountry={(code) => {
            setViewMode('catalog');
            setSelectedCountry(code);
            setPage(1);
          }}
          lang={lang}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        {/* Primary Player & Channel Guide Viewport */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-0 pb-6 sm:pt-0 sm:pb-5 max-w-[1320px] mx-auto w-full">
          {/* Dominant Focal Anchor: Live Video Player (Flush With Header) */}
          <VideoPlayer
            channel={activeChannel}
            lang={lang}
            isFavorite={activeChannel ? favoriteIds.has(activeChannel.id) : false}
            onToggleFavorite={toggleFavorite}
            onPrevChannel={handlePrevChannel}
            onNextChannel={handleNextChannel}
            hasPrev={displayedChannels.length > 1}
            hasNext={displayedChannels.length > 1}
            channelNumber={activeIndex >= 0 ? activeIndex + 1 : 0}
            totalChannels={displayedChannels.length}
            onSelectChannelByNumber={handleSelectChannelByNumber}
            getChannelNameByNumber={getChannelNameByNumber}
            authSession={authSession}
            onOpenSubscribe={openSubscribe}
            onSessionExpired={handleSessionExpired}
            onStartTrial={() => void handleStartTrial()}
            startingTrial={startingTrial}
            trialError={trialError}
            trialExpired={trialExpiredNotice}
            brandName={brandName}
            brandLogoUrl={brandLogoUrl}
          />

          {/* All-In-One Entertainment Hub (Directly Below Player) */}
          <section className="mt-4 space-y-2.5" aria-label={lang === 'bn' ? 'সব বিনোদন অপশন' : 'All-In-One Live Hub'}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <h2 className="font-display text-xs sm:text-sm font-bold tracking-wide uppercase text-white truncate">
                  {lang === 'bn' ? 'এক অ্যাপেই সবকিছু — টিভি, খেলা ও সিনেমা' : 'All-In-One Live Hub'}
                </h2>
              </div>
              <button
                type="button"
                onClick={scrollToDirectory}
                className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
              >
                <span>{lang === 'bn' ? 'চ্যানেল দেখুন' : 'Browse List'}</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Primary 3 Spotlight Cards: ALL LIVE CHANNEL, LIVE SPORTS, MOVIE */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {hubPrimaryItems.map((item) => {
                const Icon = item.Icon;
                const active = viewMode === 'catalog' && selectedCategory === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectHub(item.id)}
                    className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br p-2.5 sm:p-3.5 text-left transition-all cursor-pointer ${
                      active ? item.activeClass : item.idleClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1.5 sm:mb-2">
                      <span
                        className={`inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl shrink-0 ${
                          active ? 'bg-slate-950/20 text-slate-950' : item.iconIdleClass
                        }`}
                      >
                        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                      </span>
                      {item.count > 0 && (
                        <span
                          className={`font-mono tabular-nums text-[10px] sm:text-xs font-bold px-1.5 py-0.5 rounded-md ${
                            active ? 'bg-slate-950/20 text-slate-950' : 'bg-black/35 text-slate-200'
                          }`}
                        >
                          {item.count.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <p className="font-display text-[11px] sm:text-sm font-extrabold leading-tight tracking-tight">
                      {item.label}
                    </p>
                    <p
                      className={`hidden sm:block text-[11px] mt-0.5 leading-snug ${
                        active ? 'text-slate-900/80 font-medium' : 'text-slate-300/80'
                      }`}
                    >
                      {item.sub}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Secondary Hub Grid: Series, Kids, News, Music, Comedy, Documentary, Islamic, Entertainment, Favorites */}
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5 sm:gap-2">
              {hubSecondaryItems.map((item) => {
                const Icon = item.Icon;
                const active =
                  item.id === 'favorites'
                    ? viewMode === 'favorites'
                    : viewMode === 'catalog' && selectedCategory === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectHub(item.id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 sm:py-2.5 text-center transition-all cursor-pointer ${
                      active
                        ? `${item.activeRing} font-bold shadow-md`
                        : 'bg-[#131720]/90 hover:bg-[#1B2232] border-white/10 text-slate-200'
                    }`}
                  >
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                        active ? 'bg-slate-950/20 text-slate-950' : item.accent
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${item.id === 'favorites' && active ? 'fill-slate-950' : ''}`} />
                    </span>
                    <span className="text-[10.5px] sm:text-[11px] font-bold leading-tight truncate max-w-full">
                      {item.label}
                    </span>
                    {item.count > 0 && (
                      <span
                        className={`font-mono tabular-nums text-[9.5px] leading-none ${
                          active ? 'text-slate-900/80 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {item.count.toLocaleString()}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Account Status & Quick Actions Bar */}
          <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {authSession?.role === 'admin' ? (
                <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
                  <Shield className="w-3.5 h-3.5" />
                  {t.adminFreeBadge}
                </span>
              ) : authSession?.role === 'device' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{t.adminDeviceFreeBadge}</span>
                </span>
              ) : authSession?.role === 'trial' ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{t.trialActiveLabel}</span>
                  <span aria-hidden="true" className="text-amber-500/50">·</span>
                  <span className="font-mono font-semibold">{formatTrialCountdown(trialRemainingSec)}</span>
                  <span>{t.trialRemaining}</span>
                </span>
              ) : authSession?.role === 'subscriber' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium tabular-nums">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span className="font-mono">{authSession.phone}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>
                    {getDaysLeft(authSession.expiresAt)} {t.daysLeft}
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">
                  {t.freeForever}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAdminModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131720] hover:bg-[#1A202D] border border-white/10 text-xs font-medium text-amber-300 transition-colors whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                {t.adminPanelBtn}
              </button>

              {authSession && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131720] hover:bg-[#1A202D] border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {t.logout}
                </button>
              )}
            </div>
          </div>

          {/* Dynamic Admin Announcement / Maintenance Banner (Below Player) */}
          {(appSettings?.maintenanceMode || (appSettings?.announcementEnabled && appSettings.announcementText)) && (
            <div className="mb-4 space-y-2">
              {appSettings.maintenanceMode && (
                <div className="rounded-xl bg-gradient-to-r from-red-500/25 via-rose-500/20 to-amber-500/15 border border-red-400/50 px-4 py-3 text-sm font-semibold text-red-100">
                  {lang === 'bn'
                    ? 'জরুরি নোটিশ: অ্যাপে বর্তমানে মেইনটেনেন্স চলছে — কিছু চ্যানেল সাময়িকভাবে বন্ধ থাকতে পারে।'
                    : 'Notice: Maintenance mode is active — some channels may be temporarily unavailable.'}
                </div>
              )}
              {appSettings.announcementEnabled && appSettings.announcementText && (() => {
                const rawText = appSettings.announcementText.trim();
                const isDefaultWelcome =
                  !rawText ||
                  rawText.includes('স্বাগতম!') ||
                  rawText.includes('ফ্রি ট্রায়াল চালু করুন') ||
                  rawText.includes('Start your free trial') ||
                  rawText.includes('09611290610');
                const waDigits = (appSettings.supportWhatsapp || '+8801842630091').replace(/[^0-9]/g, '');
                const waMessage =
                  lang === 'bn'
                    ? 'আসসালামু আলাইকুম, লাইভ টিভি ট্রায়াল/পেমেন্ট বিষয়ে সহায়তা চাই।'
                    : 'Hello, I need help with the Live TV free trial or subscription payment.';
                const waHref = waDigits
                  ? `https://wa.me/${waDigits}?text=${encodeURIComponent(waMessage)}`
                  : buildWhatsappUrl(waMessage);
                const callDisplay = '+8809611290610';
                const callHref = 'tel:+8809611290610';

                return (
                  <div className="relative overflow-hidden rounded-2xl p-[1.5px] bg-gradient-to-r from-amber-400 via-fuchsia-500 to-emerald-400 shadow-lg shadow-fuchsia-950/25">
                    <div className="relative rounded-[14.5px] bg-gradient-to-r from-[#1f1635] via-[#181e3a] to-[#0f2b2d] px-4 py-3.5 sm:px-5 sm:py-4">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[14.5px] bg-[radial-gradient(circle_at_92%_0%,rgba(217,70,239,0.22),transparent_42%),radial-gradient(circle_at_8%_100%,rgba(251,191,36,0.18),transparent_42%)]"
                      />

                      <div className="relative flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-pink-500 text-slate-950 shadow-md shadow-amber-500/25">
                            <Sparkles className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 space-y-1">
                            {isDefaultWelcome ? (
                              lang === 'bn' ? (
                                <>
                                  <p className="text-[13.5px] sm:text-[15px] font-bold leading-snug text-white">
                                    যেকোনো চ্যানেল দেখতে{' '}
                                    <span className="text-amber-300">ফ্রি ট্রায়াল</span> চালু করুন, আর
                                    স্থায়ীভাবে উপভোগ করতে{' '}
                                    <span className="text-emerald-300">পেমেন্ট</span> করুন।
                                  </p>
                                  <p className="text-xs sm:text-[13px] text-slate-200/90 leading-snug">
                                    যেকোনো সহায়তায়{' '}
                                    <span className="font-semibold text-emerald-300">হোয়াটসঅ্যাপ</span>{' '}
                                    অথবা{' '}
                                    <span className="font-semibold text-sky-300">সরাসরি কল</span> করে
                                    আমাদের সাথে যোগাযোগ করুন।
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="font-display text-[14px] sm:text-[15.5px] font-bold leading-snug text-white">
                                    Start your <span className="text-amber-300">Free Trial</span> to watch
                                    any channel, or <span className="text-emerald-300">Subscribe</span> for
                                    permanent access.
                                  </p>
                                  <p className="text-xs sm:text-[13px] text-slate-200/90 leading-snug">
                                    Need help? Reach us anytime on{' '}
                                    <span className="font-semibold text-emerald-300">WhatsApp</span> or{' '}
                                    <span className="font-semibold text-sky-300">Direct Call</span>.
                                  </p>
                                </>
                              )
                            ) : (
                              <p className="font-display text-[13.5px] sm:text-[15px] font-semibold leading-snug text-amber-50">
                                {rawText}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-11 lg:pl-0">
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-3 py-1.5 text-xs sm:text-[13px] font-bold text-slate-950 shadow-md shadow-emerald-950/40 transition-all whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>WhatsApp:</span>
                            <span className="font-mono tracking-tight">+88018-42630091</span>
                          </a>
                          <a
                            href={callHref}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 px-3 py-1.5 text-xs sm:text-[13px] font-bold text-white shadow-md shadow-indigo-950/40 transition-all whitespace-nowrap"
                          >
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{lang === 'bn' ? 'কল করুন:' : 'Call:'}</span>
                            <span className="font-mono tracking-tight">{callDisplay}</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Recently Watched Strip (if available) */}
          {recentChannels.length > 1 && (
            <section className="mt-6" aria-label={t.recentlyWatched}>
              <h2 className="text-xs font-semibold text-slate-400 mb-3">
                {t.recentlyWatched}
              </h2>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-2">
                {recentChannels.map((ch) => (
                  <button
                    key={`recent-${ch.id}`}
                    type="button"
                    onClick={() => selectChannel(ch)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors shrink-0 ${
                      activeChannel?.id === ch.id
                        ? 'bg-[#1A202C] border-amber-500/50 text-white'
                        : 'bg-[#131720] hover:bg-[#191F2C] border-white/10 text-slate-200'
                    }`}
                  >
                    <ChannelLogo src={ch.logo} name={ch.name} size="sm" />
                    <div className="min-w-0 max-w-[140px]">
                      <p className="text-xs font-medium truncate">{ch.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {ch.countryFlag} {ch.countryName}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Workspace Filter & Search Toolbar */}
          <section className="mt-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Search + Mobile Country Button */}
              <div className="flex items-center gap-2.5 flex-1 max-w-xl">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  className="lg:hidden inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#131720] border border-white/10 text-xs font-medium text-slate-200 hover:bg-[#1A1F2B] whitespace-nowrap shrink-0"
                >
                  <Globe className="w-4 h-4 text-amber-400" />
                  <span>
                    {selectedCountry === 'ALL'
                      ? t.allCountries
                      : `${activeCountryObj?.flag ?? ''} ${activeCountryObj?.name ?? selectedCountry}`}
                  </span>
                </button>

                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={t.searchChannels}
                    className="w-full bg-[#131720] border border-white/10 rounded-lg pl-10 pr-9 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Right Workspace Controls: Language Toggle & Custom M3U */}
              <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0">
                <div className="flex items-center gap-1 p-1 bg-[#131720] border border-white/10 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setLang('bn')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      lang === 'bn' ? 'bg-[#222938] text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    বাংলা
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      lang === 'en' ? 'bg-[#222938] text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    EN
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setAddModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#131720] hover:bg-[#1A1F2B] border border-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>{t.addCustom.replace(/^\+\s*/, '')}</span>
                </button>
              </div>
            </div>

            {/* Quick Country Filter Bar (works inside Sports, Movies, All Live, etc.) */}
            {viewMode === 'catalog' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {QUICK_COUNTRIES.map((c) => {
                  const active = selectedCountry === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => {
                        setSelectedCountry(c.code);
                        setPage(1);
                      }}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-[#131720] text-slate-300 hover:text-white hover:bg-[#1A1F2B] border-white/10'
                      }`}
                    >
                      <span>{c.flag}</span>
                      <span>{lang === 'bn' ? c.labelBn : c.labelEn}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border bg-[#131720] hover:bg-[#1A1F2B] text-amber-300 border-amber-500/30"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'আরও দেশ' : 'More'}</span>
                </button>
              </div>
            )}

            {/* Extra Genres Row */}
            {viewMode === 'catalog' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="text-[11px] font-medium text-slate-400 shrink-0 pr-1">
                  {lang === 'bn' ? 'আরও:' : 'More:'}
                </span>
                {EXTRA_CATEGORIES.map((catId) => {
                  const active = selectedCategory === catId;
                  const count = categoryCountMap.get(catId);
                  const label = t.categories[catId] ?? catId;
                  return (
                    <button
                      key={catId}
                      type="button"
                      onClick={() => {
                        setViewMode('catalog');
                        setSelectedCategory(catId);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-amber-500/25 text-amber-200 border-amber-400/60 font-semibold'
                          : 'bg-[#131720]/75 text-slate-300 hover:text-white hover:bg-[#1A1F2B] border-white/10'
                      }`}
                    >
                      {label}
                      {count ? <span className="ml-1 font-mono text-[10px] text-slate-400">{count}</span> : null}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Directory Heading & Count */}
          <div id="channel-directory" className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2.5 scroll-mt-20">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <Tv className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-bold text-amber-300">{activeCategoryLabel}</span>
              {viewMode === 'catalog' && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-medium text-white">
                    {selectedCountry === 'ALL'
                      ? t.allCountries
                      : `${activeCountryObj?.flag ?? ''} ${activeCountryObj?.name ?? selectedCountry}`}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                {viewMode === 'favorites' ? displayedChannels.length : totalFiltered}{' '}
                {t.channelsAvailable}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {displayedChannels.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setReorderMode((m) => !m);
                    setEditingPosId(null);
                    setPosInput('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                    reorderMode
                      ? 'bg-amber-500 border-amber-400 text-slate-950'
                      : 'bg-[#131720] hover:bg-[#1B212E] border-white/15 text-slate-200'
                  }`}
                >
                  {reorderMode ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
                      <span>{lang === 'bn' ? 'সাজান' : 'Reorder'}</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => applyQuickNav(viewMode === 'favorites' ? 'all' : 'favorites')}
                className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-300 transition-colors"
              >
                <Heart className={`w-3.5 h-3.5 ${viewMode === 'favorites' ? 'fill-amber-400 text-amber-400' : ''}`} />
                <span>{t.navFavorites} ({favorites.length})</span>
              </button>
            </div>
          </div>

          {reorderMode && (
            <div className="mb-4 rounded-xl bg-[#131720] border border-amber-500/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="text-xs text-slate-200 leading-relaxed">
                {lang === 'bn'
                  ? 'যেকোনো চ্যানেলের "#1" বোতামে চাপলে সেটি সবার উপরে আসবে এবং সফটওয়্যার খুললেই সাথে সাথে চলবে। ↑ ↓ বোতাম বা # নাম্বারে ট্যাপ করেও ক্রম সাজাতে পারবেন।'
                  : 'Tap "#1" on any channel to put it first so it auto-plays when the app opens. Use ↑ ↓ or tap # to arrange any order.'}
                {savingOrder && (
                  <span className="ml-2 text-amber-300 font-medium">
                    {lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...'}
                  </span>
                )}
                {!savingOrder && orderNotice && (
                  <span className="ml-2 text-emerald-400 font-medium">{orderNotice}</span>
                )}
                {!savingOrder && !orderNotice && authSession?.role === 'admin' && viewMode !== 'favorites' && (
                  <span className="ml-2 text-amber-300/80">
                    {lang === 'bn' ? '(সব ডিভাইসে সেভ হবে)' : '(Saves globally)'}
                  </span>
                )}
              </div>

              {viewMode !== 'favorites' && channelOrder.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetOrder}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-white/10 text-xs font-medium text-slate-200 transition-colors shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              )}
            </div>
          )}

          {/* Channel Grid */}
          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-[74px] rounded-xl bg-[#131720] border border-white/5 animate-pulse p-3 flex items-center gap-3"
                >
                  <div className="w-11 h-11 rounded-lg bg-[#1D2330] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/3 bg-[#1D2330] rounded" />
                    <div className="h-2.5 w-1/2 bg-[#1D2330] rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedChannels.length === 0 ? (
            <div className="rounded-xl bg-[#131720] border border-white/10 p-10 text-center">
              <p className="font-display text-base font-semibold text-white">
                {viewMode === 'favorites' ? t.noFavoritesYet : t.noChannelsFound}
              </p>
              <p className="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">
                {viewMode === 'favorites' ? t.noFavoritesHint : t.noChannelsHint}
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors"
              >
                {t.resetFilters}
              </button>
            </div>
          ) : (
            <>
              <div
                className={
                  reorderMode
                    ? 'flex flex-col gap-2.5'
                    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'
                }
              >
                {displayedChannels.map((channel, idx) => {
                  const isPlaying = activeChannel?.id === channel.id;
                  const isFav = favoriteIds.has(channel.id);
                  const primaryCategory = channel.categories[0] ?? 'general';
                  const catLabel = t.categories[primaryCategory] ?? primaryCategory;
                  const isDragging = draggedChannelId === channel.id;
                  const isDragOver = dragOverChannelId === channel.id && draggedChannelId !== channel.id;
                  const isEditingPos = editingPosId === channel.id;

                  return (
                    <div
                      key={channel.id}
                      role="button"
                      tabIndex={0}
                      draggable={reorderMode && !isEditingPos}
                      onDragStart={(e) => {
                        if (!reorderMode) return;
                        setDraggedChannelId(channel.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', channel.id);
                      }}
                      onDragOver={(e) => {
                        if (!reorderMode || !draggedChannelId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverChannelId !== channel.id) {
                          setDragOverChannelId(channel.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverChannelId === channel.id) {
                          setDragOverChannelId(null);
                        }
                      }}
                      onDrop={(e) => {
                        if (!reorderMode) return;
                        e.preventDefault();
                        const srcId = draggedChannelId || e.dataTransfer.getData('text/plain');
                        if (srcId && srcId !== channel.id) {
                          moveChannelToIndex(srcId, idx);
                        }
                        setDraggedChannelId(null);
                        setDragOverChannelId(null);
                      }}
                      onDragEnd={() => {
                        setDraggedChannelId(null);
                        setDragOverChannelId(null);
                      }}
                      onClick={() => {
                        if (reorderMode) return;
                        selectChannel(channel);
                      }}
                      onKeyDown={(e) => {
                        if (reorderMode) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectChannel(channel);
                        }
                      }}
                      className={`group relative rounded-xl p-3 border transition-colors flex items-center justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        reorderMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      } ${
                        isDragging
                          ? 'opacity-50 bg-[#1B212E] border-amber-500/50'
                          : isDragOver
                            ? 'bg-[#1F2738] border-amber-400 ring-2 ring-amber-400/40'
                            : isPlaying
                              ? 'bg-[#1B212E] border-amber-500/60'
                              : 'bg-[#131720] hover:bg-[#191F2C] border-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {reorderMode && (
                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <GripVertical className="hidden sm:block w-4 h-4 text-slate-500" aria-hidden="true" />
                            {isEditingPos ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitPositionJump(channel.id);
                                }}
                                className="flex items-center gap-1"
                              >
                                <input
                                  type="number"
                                  min={1}
                                  max={displayedChannels.length}
                                  autoFocus
                                  value={posInput}
                                  onChange={(e) => setPosInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingPosId(null);
                                      setPosInput('');
                                    }
                                  }}
                                  className="w-12 px-1.5 py-1 rounded-md bg-black/70 border border-amber-400 text-xs font-mono text-white text-center focus:outline-none"
                                  aria-label={lang === 'bn' ? 'পজিশন নাম্বার' : 'Position number'}
                                />
                                <button
                                  type="submit"
                                  className="p-1 rounded-md bg-amber-500 text-slate-950"
                                  aria-label={lang === 'bn' ? 'সেভ' : 'Apply position'}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPosId(channel.id);
                                  setPosInput(String(idx + 1));
                                }}
                                title={lang === 'bn' ? 'নাম্বার বদলাতে ট্যাপ করুন' : 'Tap to jump to position'}
                                className="min-w-[34px] px-1.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono tabular-nums text-xs font-semibold"
                              >
                                #{idx + 1}
                              </button>
                            )}
                          </div>
                        )}

                        <ChannelLogo src={channel.logo} name={channel.name} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="text-sm font-semibold text-slate-100 group-hover:text-white truncate">
                              {channel.name}
                            </h3>
                            {!reorderMode &&
                              viewMode === 'catalog' &&
                              selectedCountry === 'ALL' &&
                              selectedCategory === 'ALL' &&
                              !debouncedSearch &&
                              idx === 0 && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[9.5px] font-bold text-amber-300 leading-none">
                                  {lang === 'bn' ? '#১ অটো' : '#1 START'}
                                </span>
                              )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 truncate">
                            <span className="truncate">
                              {channel.countryFlag} {channel.countryName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize truncate">{catLabel}</span>
                          </div>
                        </div>
                      </div>

                      {reorderMode ? (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveChannelToIndex(channel.id, 0)}
                            title={lang === 'bn' ? '#১ নম্বরে নিন (অটো প্লে)' : 'Set as #1 (auto-play on launch)'}
                            aria-label={lang === 'bn' ? '#১ নম্বরে নিন' : 'Set as #1'}
                            className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-400 border border-amber-400/50 text-amber-200 hover:text-slate-950 text-[11px] font-bold disabled:opacity-30 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowUpToLine className="w-3 h-3" />
                            <span>#1</span>
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveChannelToIndex(channel.id, idx - 1)}
                            title={lang === 'bn' ? 'এক ধাপ উপরে' : 'Move up'}
                            aria-label={lang === 'bn' ? 'এক ধাপ উপরে' : 'Move up'}
                            className="p-1.5 rounded-lg bg-[#1A202E] hover:bg-amber-500/20 border border-white/10 text-slate-200 hover:text-amber-300 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayedChannels.length - 1}
                            onClick={() => moveChannelToIndex(channel.id, idx + 1)}
                            title={lang === 'bn' ? 'এক ধাপ নিচে' : 'Move down'}
                            aria-label={lang === 'bn' ? 'এক ধাপ নিচে' : 'Move down'}
                            className="p-1.5 rounded-lg bg-[#1A202E] hover:bg-amber-500/20 border border-white/10 text-slate-200 hover:text-amber-300 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayedChannels.length - 1}
                            onClick={() => moveChannelToIndex(channel.id, displayedChannels.length - 1)}
                            title={lang === 'bn' ? 'সবার নিচে' : 'Move to bottom'}
                            aria-label={lang === 'bn' ? 'সবার নিচে' : 'Move to bottom'}
                            className="p-1.5 rounded-lg bg-[#1A202E] hover:bg-amber-500/20 border border-white/10 text-slate-200 hover:text-amber-300 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                          >
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(channel);
                          }}
                          aria-label={isFav ? t.favoriteRemove : t.favoriteAdd}
                          className="p-2 rounded-lg text-slate-500 hover:text-amber-400 hover:bg-white/5 transition-colors shrink-0"
                        >
                          <Heart
                            className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`}
                          />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {viewMode === 'catalog' && hasMore && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-6 py-2.5 rounded-lg bg-[#131720] hover:bg-[#1B212E] border border-white/10 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
                  >
                    {loadingMore ? t.connecting : t.loadMore}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Subscription Pricing & Support Contact Section */}
          <SupportSection
            lang={lang}
            onOpenPlans={() => openSubscribe('plans')}
            onOpenAdmin={() => setAdminModalOpen(true)}
          />

          {/* Clean Minimal Footer */}
          <footer className="mt-8 pt-6 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-300">
            <span>{brandName} · {brandTagline}</span>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 font-semibold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{t.downloadApp}</span>
            </button>
          </footer>
        </main>
      </div>

      {/* Offline Status Toast */}
      <OfflineIndicator lang={lang} />

      {/* Compact Floating WhatsApp Support Button */}
      <a
        href={buildWhatsappUrl(
          lang === 'bn'
            ? 'আসসালামু আলাইকুম, 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 সম্পর্কে সাহায্য প্রয়োজন।'
            : 'Hello, I need help with 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥.',
        )}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t.supportWhatsapp}
        title={t.supportWhatsapp}
        className="fixed bottom-5 right-5 z-40 w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      >
        <MessageCircle className="w-5 h-5" />
      </a>

      {/* Modals */}
      <DownloadAppModal
        open={downloadOpen}
        onClose={() => setDownloadOpen(false)}
        lang={lang}
        isInstallable={pwa.isInstallable}
        isInstalled={pwa.isInstalled}
        detectedPlatform={pwa.platform}
        initialPlatform={downloadPlatform}
        appSettings={appSettings}
        onInstall={pwa.install}
      />

      <AddPlaylistModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        authToken={authSession?.token ?? null}
        onAddChannels={(added) => {
          setCustomChannels((prev) => [...added, ...prev]);
          if (added[0]) {
            selectChannel(added[0]);
          }
        }}
        lang={lang}
      />

      <SubscriptionModal
        open={subModalOpen}
        expiredBanner={expiredNotice}
        onClose={() => setSubModalOpen(false)}
        onSwitchToAdmin={() => {
          setSubModalOpen(false);
          setAdminModalOpen(true);
        }}
        onDeviceAuthenticated={handleAuthenticated}
        brandName={brandName}
        brandLogoUrl={brandLogoUrl}
        lang={lang}
      />

      <AdminPanelModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        authSession={authSession}
        onAdminAuthenticated={handleAuthenticated}
        onRefreshAdminSession={() => refreshAdminSessionViaGoogle(true)}
        onLogout={handleLogout}
        appSettings={appSettings}
        onDataChanged={(scopes) => {
          if (scopes.includes('settings')) void fetchAppSettings();
          if (scopes.includes('catalog')) setCatalogReloadTick((n) => n + 1);
        }}
        lang={lang}
      />
    </div>
  );
}
