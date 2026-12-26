import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Sparkles,
  Layers,
  RotateCcw,
  BookOpen,
  Volume2,
  Turtle,
  Repeat,
  Mic,
  Star,
  Heart,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Edit3,
  Copy,
  Search,
  Settings,
  User,
  LogOut,
  Cloud,
  CloudOff,
  RefreshCw,
  ShieldCheck,
  Lock,
  Mail,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
  Wifi,
  WifiOff,
  Download,
  Upload,
  PenTool,
  Maximize2,
  Flame,
  Award,
  Clock,
  Database,
  ArrowRight,
  Undo2,
  KeyRound,
  Loader2,
  Play,
  RotateCw,
  Info,
} from 'lucide-react';

// ============================================================================
// 1. TYPES & 12 SYNCED DATA MODELS
// ============================================================================
interface KeywordItem {
  word: string;
  pinyin: string;
  meaning: string;
}

interface Flashcard {
  id: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radical: string;
  breakdown: string;
  exampleHanzi: string;
  examplePinyin: string;
  exampleMeaning: string;
  grammar: string;
  keyWords: KeywordItem[];
  topic: string;
  hskLevel: string;
  emoji: string;
  isFavorite: boolean;
  status: 'new' | 'review' | 'mastered';
  reviewCount: number;
  updatedAt: number;
}

interface Deck {
  id: string;
  name: string;
  description: string;
  topic: string;
  hskLevel: string;
  createdAt: number;
  updatedAt: number;
  cards: Flashcard[];
}

interface StudyHistoryItem {
  id: string;
  date: string;
  deckId: string;
  deckName: string;
  cardsStudied: number;
  durationSec: number;
  timestamp: number;
}

interface CompletedLesson {
  id: string;
  deckId: string;
  deckName: string;
  completedAt: number;
}

interface InProgressLesson {
  deckId: string;
  cardIndex: number;
  updatedAt: number;
}

interface QuizResult {
  id: string;
  deckId: string;
  deckName: string;
  mode: number;
  score: number;
  total: number;
  accuracy: number;
  timestamp: number;
}

interface AnswerLog {
  id: string;
  cardId: string;
  hanzi: string;
  isCorrect: boolean;
  source: 'quiz' | 'flashcard';
  timestamp: number;
}

interface ExerciseHistoryItem {
  id: string;
  type: 'writing' | 'speaking' | 'quiz';
  hanzi: string;
  score?: number;
  timestamp: number;
}

interface TopicProgress {
  topic: string;
  totalCards: number;
  masteredCards: number;
  reviewCards: number;
  percent: number;
  updatedAt: number;
}

interface LearningLevel {
  hskTarget: string;
  xp: number;
  level: number;
  updatedAt: number;
}

interface StudyTimeStats {
  totalStudySeconds: number;
  streak: number;
  lastStudyDate: string;
  dailyCounts: Record<string, number>;
  updatedAt: number;
}

interface UserSettings {
  autoPlayAudio: boolean;
  uiSounds: boolean;
  showFrontEmoji: boolean;
  speechRate: number;
  voiceType: 'standard' | 'slow';
  updatedAt: number;
}

interface UserLearningPayload {
  decks: Deck[];
  favorite_cards: string[];
  study_history: StudyHistoryItem[];
  completed_lessons: CompletedLesson[];
  in_progress_lessons: Record<string, InProgressLesson>;
  quiz_results: QuizResult[];
  answer_logs: AnswerLog[];
  exercise_history: ExerciseHistoryItem[];
  topic_progress: Record<string, TopicProgress>;
  learning_level: LearningLevel;
  study_time: StudyTimeStats;
  user_settings: UserSettings;
  updatedAt: number;
}

interface SupabaseConfig {
  url: string;
  anonKey: string;
}

interface SupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: {
    id: string;
    email: string;
    email_confirmed_at?: string | null;
    user_metadata?: {
      full_name?: string;
      hsk_target?: string;
    };
  };
}

interface UndoAction {
  cardId: string;
  prevStatus: 'new' | 'review' | 'mastered';
  prevReviewCount: number;
  prevIndex: number;
}

type TabKey = 'create' | 'study' | 'review' | 'decks';
type DrawerKind = 'radicals' | 'example' | 'illustration' | 'writing' | 'speaking' | null;
type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

// ============================================================================
// 2. SQL SCHEMA & RLS SNIPPET (READY FOR SUPABASE SQL EDITOR)
// ============================================================================
const SUPABASE_SQL_SCHEMA = `-- 1. Bảng lưu trữ đồng bộ 12 nhóm dữ liệu học tập theo từng tài khoản
CREATE TABLE IF NOT EXISTS public.user_learning_sync (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Bật Row Level Security (RLS) bắt buộc
ALTER TABLE public.user_learning_sync ENABLE ROW LEVEL SECURITY;

-- 3. Chính sách RLS: Mỗi người dùng CHỈ được xem/thêm/sửa/xóa dữ liệu của chính mình
CREATE POLICY "Users can view own learning data"
  ON public.user_learning_sync FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own learning data"
  ON public.user_learning_sync FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own learning data"
  ON public.user_learning_sync FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own learning data"
  ON public.user_learning_sync FOR DELETE
  USING (auth.uid() = user_id);

-- 4. Bật Realtime cho bảng user_learning_sync để đồng bộ tức thì đa thiết bị
ALTER PUBLICATION supabase_realtime ADD TABLE public.user_learning_sync;`;

// ============================================================================
// 3. SAFE STORAGE, ENV & SECURITY HELPERS
// ============================================================================
const STORAGE_KEYS = {
  GUEST_DATA: 'hanngu_local_guest_data',
  LEGACY_V5_DECKS: 'hanngu_v5_decks',
  LEGACY_DECKS: 'hanngu_decks',
  LEGACY_STATE_V1: 'hanngu_state_v1',
  SUPABASE_CFG: 'hanngu_supabase_config',
  SUPABASE_SESSION: 'hanngu_supabase_session',
  OFFLINE_QUEUE: 'hanngu_offline_queue',
  ACTIVE_DECK: 'hanngu_active_deck_id',
};

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getDateKeyOffset(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function safeLoad<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSave<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function safeRemove(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function shuffleList<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatStudyTime(seconds: number): string {
  if (seconds < 60) return `${seconds} giây`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} phút`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}g ${rem}p`;
}

function calcHanziSimilarity(spoken: string, target: string): number {
  const a = spoken.replace(/[^\u4e00-\u9fff]/g, '');
  const b = target.replace(/[^\u4e00-\u9fff]/g, '');
  if (!a || !b) return 0;
  if (a === b) return 100;
  const arrA = Array.from(a);
  const arrB = Array.from(b);
  let matched = 0;
  const used = new Set<number>();
  for (const ch of arrA) {
    const idx = arrB.findIndex((c, i) => c === ch && !used.has(i));
    if (idx !== -1) {
      matched++;
      used.add(idx);
    }
  }
  return Math.round((matched / Math.max(arrA.length, arrB.length)) * 100);
}

// Security: Reject Supabase service_role key on frontend!
function isServiceRoleKey(key: string): boolean {
  try {
    const trimmed = key.trim();
    if (!trimmed) return false;
    if (trimmed.includes('service_role')) return true;
    const parts = trimmed.split('.');
    if (parts.length === 3) {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const decoded = JSON.parse(atob(padded));
      if (decoded?.role === 'service_role') return true;
    }
    return false;
  } catch {
    return false;
  }
}

function loadInitialSupabaseConfig(): SupabaseConfig {
  try {
    let envUrl = '';
    let envKey = '';
    try {
      const metaEnv = (import.meta as any)?.env;
      if (metaEnv?.VITE_SUPABASE_URL) envUrl = String(metaEnv.VITE_SUPABASE_URL);
      if (metaEnv?.VITE_SUPABASE_ANON_KEY) envKey = String(metaEnv.VITE_SUPABASE_ANON_KEY);
    } catch {
      // ignore
    }
    if (!envUrl && typeof window !== 'undefined' && (window as any).__ENV__) {
      envUrl = String((window as any).__ENV__.VITE_SUPABASE_URL || '');
      envKey = String((window as any).__ENV__.VITE_SUPABASE_ANON_KEY || '');
    }
    if (envUrl && envKey && !isServiceRoleKey(envKey)) {
      return { url: envUrl.replace(/\/+$/, ''), anonKey: envKey };
    }
    const stored = safeLoad<SupabaseConfig>(STORAGE_KEYS.SUPABASE_CFG, { url: '', anonKey: '' });
    if (stored.url && stored.anonKey && !isServiceRoleKey(stored.anonKey)) {
      return { url: stored.url.replace(/\/+$/, ''), anonKey: stored.anonKey };
    }
  } catch {
    // ignore
  }
  return { url: '', anonKey: '' };
}

// ============================================================================
// 4. REAL SUPABASE CLOUD CLIENT (PURE FETCH + REALTIME WEBSOCKET)
// ============================================================================
class SupabaseCloudClient {
  url: string;
  anonKey: string;

  constructor(config: SupabaseConfig) {
    this.url = config.url.replace(/\/+$/, '');
    this.anonKey = config.anonKey.trim();
  }

  isConfigured(): boolean {
    return Boolean(this.url && this.anonKey && !isServiceRoleKey(this.anonKey));
  }

  private headers(accessToken?: string): Record<string, string> {
    const h: Record<string, string> = {
      apikey: this.anonKey,
      'Content-Type': 'application/json',
    };
    if (accessToken) {
      h['Authorization'] = `Bearer ${accessToken}`;
    } else {
      h['Authorization'] = `Bearer ${this.anonKey}`;
    }
    return h;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.isConfigured()) {
      return { ok: false, message: 'Chưa nhập URL hoặc Anon Key hợp lệ.' };
    }
    try {
      const res = await fetch(`${this.url}/auth/v1/settings`, {
        headers: { apikey: this.anonKey },
      });
      if (res.ok) {
        return { ok: true, message: 'Kết nối máy chủ Supabase thành công!' };
      }
      return { ok: false, message: `Máy chủ phản hồi mã lỗi HTTP ${res.status}.` };
    } catch {
      return { ok: false, message: 'Không thể kết nối tới URL Supabase. Kiểm tra lại đường dẫn.' };
    }
  }

  async signUp(email: string, password: string, fullName: string) {
    const res = await fetch(`${this.url}/auth/v1/signup`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        email,
        password,
        data: { full_name: fullName, hsk_target: 'HSK 2' },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.msg || data.error_description || data.message || 'Đăng ký thất bại');
    return data;
  }

  async signInWithPassword(email: string, password: string): Promise<SupabaseSession> {
    const res = await fetch(`${this.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error_description || data.msg || 'Email hoặc mật khẩu không đúng');
    return data as SupabaseSession;
  }

  async recoverPassword(email: string) {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : '';
    const res = await fetch(`${this.url}/auth/v1/recover`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ email, redirect_to: redirectTo }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.msg || data.error_description || 'Không thể gửi email khôi phục');
    }
    return true;
  }

  async resendVerification(email: string) {
    const res = await fetch(`${this.url}/auth/v1/resend`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ type: 'signup', email }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.msg || 'Không thể gửi lại email xác thực');
    }
    return true;
  }

  async getUser(accessToken: string) {
    const res = await fetch(`${this.url}/auth/v1/user`, {
      headers: this.headers(accessToken),
    });
    if (!res.ok) throw new Error('Phiên đăng nhập đã hết hạn');
    return await res.json();
  }

  async updateUser(
    accessToken: string,
    updates: { password?: string; data?: { full_name?: string; hsk_target?: string } }
  ) {
    const res = await fetch(`${this.url}/auth/v1/user`, {
      method: 'PUT',
      headers: this.headers(accessToken),
      body: JSON.stringify(updates),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.msg || data.error_description || 'Cập nhật thất bại');
    return data;
  }

  async signOut(accessToken: string) {
    try {
      await fetch(`${this.url}/auth/v1/logout`, {
        method: 'POST',
        headers: this.headers(accessToken),
      });
    } catch {
      // ignore
    }
  }

  getGoogleOAuthUrl(): string {
    const redirectTo =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    return `${this.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(
      redirectTo
    )}`;
  }

  async fetchLearningData(
    accessToken: string,
    userId: string
  ): Promise<{ payload: UserLearningPayload; updated_at: string } | null> {
    const res = await fetch(
      `${this.url}/rest/v1/user_learning_sync?user_id=eq.${encodeURIComponent(
        userId
      )}&select=payload,updated_at`,
      {
        headers: this.headers(accessToken),
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Lỗi tải dữ liệu (${res.status}): ${errText}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows[0];
  }

  async upsertLearningData(
    accessToken: string,
    userId: string,
    email: string,
    fullName: string,
    payload: UserLearningPayload
  ): Promise<boolean> {
    const res = await fetch(`${this.url}/rest/v1/user_learning_sync`, {
      method: 'POST',
      headers: {
        ...this.headers(accessToken),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        user_id: userId,
        email,
        full_name: fullName,
        payload,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Lỗi lưu dữ liệu (${res.status}): ${errText}`);
    }
    return true;
  }

  subscribeRealtime(
    accessToken: string,
    userId: string,
    onRemotePayload: (payload: UserLearningPayload) => void
  ): () => void {
    let ws: WebSocket | null = null;
    let heartbeatTimer: number | null = null;
    try {
      const wsBase = this.url.replace(/^http/, 'ws');
      const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(
        this.anonKey
      )}&vsn=1.0.0`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        ws?.send(
          JSON.stringify({
            topic: `realtime:public:user_learning_sync:user_id=eq.${userId}`,
            event: 'phx_join',
            payload: {
              config: {
                postgres_changes: [
                  {
                    event: '*',
                    schema: 'public',
                    table: 'user_learning_sync',
                    filter: `user_id=eq.${userId}`,
                  },
                ],
              },
              access_token: accessToken,
            },
            ref: '1',
          })
        );
        heartbeatTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: 'hb' }));
          }
        }, 25000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const record = msg?.payload?.data?.record || msg?.payload?.record;
          if (record?.payload && typeof record.payload === 'object') {
            onRemotePayload(record.payload as UserLearningPayload);
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // Realtime optional fallback
    }

    return () => {
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }
}

// ============================================================================
// 5. ERROR BOUNDARY
// ============================================================================
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Lỗi không xác định' };
  }

  componentDidCatch() {
    // Handled gracefully
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#FAF7F2] flex items-center justify-center p-6">
          <div className="bg-white rounded-3xl border border-[#EBE4D8] p-6 max-w-sm w-full text-center shadow-lg space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FBECE8] text-[#C84B31] flex items-center justify-center">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-bold text-[#1F2933]">Đã xảy ra sự cố hiển thị</h2>
            <p className="text-xs text-[#5E6B73]">
              Chi tiết: {this.state.message}. Dữ liệu học tập của bạn vẫn được bảo toàn an toàn.
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                try {
                  window.location.reload();
                } catch {
                  // ignore
                }
              }}
              className="w-full py-3 rounded-2xl bg-[#1B5E3F] text-white text-sm font-bold"
            >
              Khôi phục ứng dụng
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// 6. AUDIO ENGINE (3-TIER CHINESE AUDIO + WEB AUDIO UI SOUNDS)
// ============================================================================
let sharedAudioCtx: AudioContext | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let audioSequenceToken = 0;

function playUiSound(type: 'flip' | 'left' | 'right' | 'correct' | 'wrong', enabled: boolean) {
  if (!enabled) return;
  try {
    if (typeof window === 'undefined') return;
    if (!sharedAudioCtx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC) sharedAudioCtx = new AC();
    }
    if (!sharedAudioCtx) return;
    if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume().catch(() => {});
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);

    if (type === 'flip') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.07);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === 'left') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.12);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.13);
    } else if (type === 'right' || type === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.06);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(160, now + 0.15);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.16);
    }
  } catch {
    // ignore
  }
}

function stopChineseAudio() {
  audioSequenceToken++;
  try {
    if (activeHtmlAudio) {
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
      activeHtmlAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
}

function playSingleUtterance(text: string, rate: number): Promise<void> {
  return new Promise((resolve) => {
    const clean = text.trim();
    if (!clean) return resolve();

    const playWebSpeech = () => {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(clean);
          utter.lang = 'zh-CN';
          utter.rate = Math.max(0.55, Math.min(1.4, rate));
          const voices = window.speechSynthesis.getVoices() || [];
          const zhVoice = voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
          if (zhVoice) utter.voice = zhVoice;
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              resolve();
            }
          };
          utter.onend = finish;
          utter.onerror = finish;
          window.speechSynthesis.speak(utter);
          window.setTimeout(finish, Math.max(2400, clean.length * 650));
          return;
        }
      } catch {
        // ignore
      }
      resolve();
    };

    try {
      if (typeof Audio !== 'undefined') {
        const audio = new Audio(
          `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&le=zh`
        );
        audio.playbackRate = Math.max(0.55, Math.min(1.4, rate));
        activeHtmlAudio = audio;
        audio.onended = () => resolve();
        audio.onerror = () => playWebSpeech();
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => playWebSpeech());
        }
        return;
      }
    } catch {
      // ignore
    }
    playWebSpeech();
  });
}

async function speakChinese(
  text: string,
  options: { rate?: number; repeat?: number; spellChars?: boolean } = {}
) {
  const { rate = 0.95, repeat = 1, spellChars = false } = options;
  stopChineseAudio();
  const token = audioSequenceToken;
  const chunks = spellChars
    ? Array.from(text).filter((c) => /[\u4e00-\u9fff]/.test(c))
    : [text];
  if (chunks.length === 0) return;

  for (let r = 0; r < repeat; r++) {
    for (const chunk of chunks) {
      if (token !== audioSequenceToken) return;
      await playSingleUtterance(chunk, rate);
      if (token !== audioSequenceToken) return;
      if (spellChars || repeat > 1) {
        await new Promise((res) => window.setTimeout(res, 260));
      }
    }
  }
}

// ============================================================================
// 7. GEMINI API HELPER (EXPONENTIAL BACKOFF)
// ============================================================================
async function callGeminiFlash(payload: Record<string, any>): Promise<any> {
  const apiKey = '';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;
  const delays = [1000, 2000, 4000];
  for (let i = 0; i <= delays.length; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (i < delays.length && (res.status === 429 || res.status >= 500)) {
          await new Promise((r) => setTimeout(r, delays[i]));
          continue;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      if (i < delays.length) {
        await new Promise((r) => setTimeout(r, delays[i]));
        continue;
      }
      throw err;
    }
  }
}

// ============================================================================
// 8. STARTER DATA (3 DECKS, 18 COMPLETE CARDS) & SMART MERGE ENGINE
// ============================================================================
function createCard(
  data: Omit<Flashcard, 'id' | 'isFavorite' | 'status' | 'reviewCount' | 'updatedAt'>,
  id: string
): Flashcard {
  return {
    ...data,
    id,
    isFavorite: false,
    status: 'new',
    reviewCount: 0,
    updatedAt: Date.now(),
  };
}

function getStarterDecks(): Deck[] {
  const now = Date.now();
  return [
    {
      id: 'deck_hsk1',
      name: 'HSK 1 – Giao tiếp cơ bản',
      description: '6 từ & mẫu câu chào hỏi, cảm ơn, xin lỗi, tạm biệt thiết yếu.',
      topic: 'Giao tiếp HSK 1',
      hskLevel: 'HSK 1',
      createdAt: now - 86400000 * 3,
      updatedAt: now - 86400000 * 3,
      cards: [
        createCard(
          {
            hanzi: '你好',
            pinyin: 'nǐ hǎo',
            meaning: 'Xin chào',
            radical: '亻(Nhân đứng) + 女 (Nữ) + 子 (Tử)',
            breakdown: '你 (bạn) + 好 (tốt đẹp — người mẹ bồng con tượng trưng cho điều tốt lành).',
            exampleHanzi: '你好，很高兴认识你！',
            examplePinyin: 'Nǐ hǎo, hěn gāoxìng rènshi nǐ!',
            exampleMeaning: 'Xin chào, rất vui được làm quen với bạn!',
            grammar: 'Hai thanh 3 đi liền nhau (nǐ + hǎo), âm tiết đầu biến điệu đọc thành thanh 2: ní hǎo.',
            keyWords: [
              { word: '高兴', pinyin: 'gāoxìng', meaning: 'vui vẻ' },
              { word: '认识', pinyin: 'rènshi', meaning: 'quen biết' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '👋',
          },
          'c_hsk1_1'
        ),
        createCard(
          {
            hanzi: '谢谢',
            pinyin: 'xièxie',
            meaning: 'Cảm ơn',
            radical: '讠(Ngôn: lời nói)',
            breakdown: '谢 gồm bộ Ngôn 讠(lời nói) + 射 — dùng lời nói bày tỏ lòng biết ơn.',
            exampleHanzi: '谢谢你的帮忙！',
            examplePinyin: 'Xièxie nǐ de bāngmáng!',
            exampleMeaning: 'Cảm ơn sự giúp đỡ của bạn!',
            grammar: 'Âm tiết thứ hai đọc thanh nhẹ (xièxie). Đáp lại lịch sự bằng 不客气.',
            keyWords: [
              { word: '你的', pinyin: 'nǐ de', meaning: 'của bạn' },
              { word: '帮忙', pinyin: 'bāngmáng', meaning: 'giúp đỡ' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '🙏',
          },
          'c_hsk1_2'
        ),
        createCard(
          {
            hanzi: '对不起',
            pinyin: 'duìbuqǐ',
            meaning: 'Xin lỗi',
            radical: '寸 (Thốn) + 走 (Tẩu)',
            breakdown: '对 (đối diện) + 不起 (không dám ngẩng lên) — cảm thấy có lỗi với ai đó.',
            exampleHanzi: '对不起，我来晚了。',
            examplePinyin: 'Duìbuqǐ, wǒ lái wǎn le.',
            exampleMeaning: 'Xin lỗi, tôi đến muộn rồi.',
            grammar: 'Dùng khi mắc lỗi thực sự. Câu đáp lại chuẩn nhất là 没关系 (không sao đâu).',
            keyWords: [
              { word: '来', pinyin: 'lái', meaning: 'đến' },
              { word: '晚了', pinyin: 'wǎn le', meaning: 'muộn rồi' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '🙇',
          },
          'c_hsk1_3'
        ),
        createCard(
          {
            hanzi: '请问',
            pinyin: 'qǐngwèn',
            meaning: 'Xin hỏi',
            radical: '讠(Ngôn) + 门 (Môn: cửa) + 口 (Khẩu)',
            breakdown: '请 (xin/mời) + 问 (ghé miệng 口 vào cửa 门 để hỏi thăm).',
            exampleHanzi: '请问，洗手间在哪里？',
            examplePinyin: 'Qǐngwèn, xǐshǒujiān zài nǎlǐ?',
            exampleMeaning: 'Xin hỏi, nhà vệ sinh ở đâu ạ?',
            grammar: 'Đặt ở đầu câu hỏi để thể hiện sự lịch sự khi hỏi đường hoặc hỏi thông tin.',
            keyWords: [
              { word: '洗手间', pinyin: 'xǐshǒujiān', meaning: 'nhà vệ sinh' },
              { word: '哪里', pinyin: 'nǎlǐ', meaning: 'ở đâu' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '🙋',
          },
          'c_hsk1_4'
        ),
        createCard(
          {
            hanzi: '没关系',
            pinyin: 'méi guānxi',
            meaning: 'Không sao đâu',
            radical: '氵(Thủy: nước) + 糸 (Mịch: sợi tơ)',
            breakdown: '没 (không có) + 关系 (mối liên hệ/ảnh hưởng) — không có vấn đề gì đáng ngại.',
            exampleHanzi: '没关系，下次注意就好。',
            examplePinyin: 'Méi guānxi, xiàcì zhùyì jiù hǎo.',
            exampleMeaning: 'Không sao đâu, lần sau chú ý là được.',
            grammar: 'Câu đáp lại lịch sự, thân thiện cho lời xin lỗi 对不起.',
            keyWords: [
              { word: '下次', pinyin: 'xiàcì', meaning: 'lần sau' },
              { word: '注意', pinyin: 'zhùyì', meaning: 'chú ý' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '😊',
          },
          'c_hsk1_5'
        ),
        createCard(
          {
            hanzi: '再见',
            pinyin: 'zàijiàn',
            meaning: 'Tạm biệt',
            radical: '冂 (Quynh) + 见 (Kiến: gặp mặt)',
            breakdown: '再 (lại một lần nữa) + 见 (gặp mặt) — hẹn gặp lại lần sau.',
            exampleHanzi: '明天见，再见！',
            examplePinyin: 'Míngtiān jiàn, zàijiàn!',
            exampleMeaning: 'Mai gặp nhé, tạm biệt!',
            grammar: 'Dùng khi chia tay lịch sự với bạn bè, thầy cô hoặc đồng nghiệp.',
            keyWords: [
              { word: '明天', pinyin: 'míngtiān', meaning: 'ngày mai' },
              { word: '见', pinyin: 'jiàn', meaning: 'gặp mặt' },
            ],
            topic: 'Giao tiếp HSK 1',
            hskLevel: 'HSK 1',
            emoji: '🌅',
          },
          'c_hsk1_6'
        ),
      ],
    },
    {
      id: 'deck_restaurant',
      name: 'Nhà hàng & Ẩm thực',
      description: '6 từ vựng thiết yếu khi xem thực đơn, gọi món, chọn vị và thanh toán.',
      topic: 'Nhà hàng & Ẩm thực',
      hskLevel: 'HSK 2',
      createdAt: now - 86400000 * 2,
      updatedAt: now - 86400000 * 2,
      cards: [
        createCard(
          {
            hanzi: '菜单',
            pinyin: 'càidān',
            meaning: 'Thực đơn',
            radical: '艹 (Thảo đầu) + 单 (tờ đơn)',
            breakdown: '菜 (món ăn) + 单 (danh sách/tờ đơn) — danh sách các món ăn của nhà hàng.',
            exampleHanzi: '服务员，请给我看一下菜单。',
            examplePinyin: 'Fúwùyuán, qǐng gěi wǒ kàn yíxià càidān.',
            exampleMeaning: 'Phục vụ ơi, làm ơn cho tôi xem thực đơn một chút.',
            grammar: 'Động từ + 一下 (yíxià) giúp câu yêu cầu trở nên nhẹ nhàng, lịch sự hơn.',
            keyWords: [
              { word: '给我', pinyin: 'gěi wǒ', meaning: 'cho tôi' },
              { word: '看一下', pinyin: 'kàn yíxià', meaning: 'xem một chút' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 2',
            emoji: '📖',
          },
          'c_rest_1'
        ),
        createCard(
          {
            hanzi: '点菜',
            pinyin: 'diǎncài',
            meaning: 'Gọi món',
            radical: '灬 (Hỏa) + 艹 (Thảo đầu)',
            breakdown: '点 (chấm chọn) + 菜 (món ăn) — chỉ tay chọn món trên thực đơn.',
            exampleHanzi: '我们准备好了，现在可以点菜。',
            examplePinyin: 'Wǒmen zhǔnbèi hǎo le, xiànzài kěyǐ diǎncài.',
            exampleMeaning: 'Chúng tôi chọn xong rồi, bây giờ có thể gọi món.',
            grammar: '点菜 là động từ ly hợp: 点两个菜 (gọi hai món).',
            keyWords: [
              { word: '准备', pinyin: 'zhǔnbèi', meaning: 'chuẩn bị' },
              { word: '现在', pinyin: 'xiànzài', meaning: 'bây giờ' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 2',
            emoji: '🍜',
          },
          'c_rest_2'
        ),
        createCard(
          {
            hanzi: '买单',
            pinyin: 'mǎidān',
            meaning: 'Tính tiền / Thanh toán',
            radical: '乛 + 大 + 单 (hóa đơn)',
            breakdown: '买 (trả tiền) + 单 (hóa đơn) — thanh toán hóa đơn bữa ăn.',
            exampleHanzi: '服务员，麻烦买单！',
            examplePinyin: 'Fúwùyuán, máfan mǎidān!',
            exampleMeaning: 'Phục vụ ơi, làm phiền tính tiền giúp tôi!',
            grammar: 'Có thể dùng 结账 (jiézhàng) với nghĩa tương đương trong nhà hàng.',
            keyWords: [
              { word: '麻烦', pinyin: 'máfan', meaning: 'làm phiền' },
              { word: '服务员', pinyin: 'fúwùyuán', meaning: 'phục vụ' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 2',
            emoji: '🧾',
          },
          'c_rest_3'
        ),
        createCard(
          {
            hanzi: '好吃',
            pinyin: 'hǎochī',
            meaning: 'Ngon miệng',
            radical: '女 (Nữ) + 口 (Khẩu: miệng)',
            breakdown: '好 (tốt) + 吃 (ăn — có bộ Khẩu 口) — ăn vào thấy rất ngon.',
            exampleHanzi: '这家店的饺子非常好吃！',
            examplePinyin: 'Zhè jiā diàn de jiǎozi fēicháng hǎochī!',
            exampleMeaning: 'Sủi cảo của quán này cực kỳ ngon!',
            grammar: 'Dùng 好吃 cho đồ ăn và 好喝 (hǎohē) cho đồ uống.',
            keyWords: [
              { word: '饺子', pinyin: 'jiǎozi', meaning: 'sủi cảo' },
              { word: '非常', pinyin: 'fēicháng', meaning: 'vô cùng' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 1',
            emoji: '🥟',
          },
          'c_rest_4'
        ),
        createCard(
          {
            hanzi: '不要辣',
            pinyin: 'búyào là',
            meaning: 'Không lấy cay',
            radical: '一 (Nhất) + 辛 (Tân: vị cay)',
            breakdown: '不要 (không cần/không lấy) + 辣 (cay) — yêu cầu món ăn không bỏ ớt.',
            exampleHanzi: '老板，这碗面不要辣。',
            examplePinyin: 'Lǎobǎn, zhè wǎn miàn búyào là.',
            exampleMeaning: 'Chủ quán ơi, bát mì này không lấy cay nhé.',
            grammar: '不 (bù) đứng trước thanh 4 (yào) biến điệu đọc thành thanh 2 (búyào).',
            keyWords: [
              { word: '老板', pinyin: 'lǎobǎn', meaning: 'chủ quán' },
              { word: '这碗面', pinyin: 'zhè wǎn miàn', meaning: 'bát mì này' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 2',
            emoji: '🌶️',
          },
          'c_rest_5'
        ),
        createCard(
          {
            hanzi: '服务员',
            pinyin: 'fúwùyuán',
            meaning: 'Nhân viên phục vụ',
            radical: '月 (Nguyệt) + 力 (Lực) + 口 (Khẩu)',
            breakdown: '服务 (phục vụ) + 员 (nhân viên) — người phục vụ thực khách tại quán.',
            exampleHanzi: '服务员，请帮我加一点热水。',
            examplePinyin: 'Fúwùyuán, qǐng bāng wǒ jiā yìdiǎn rèshuǐ.',
            exampleMeaning: 'Phục vụ ơi, làm ơn châm thêm giúp tôi chút nước nóng.',
            grammar: 'Gọi nhân viên trong nhà hàng Trung Quốc chỉ cần nói lịch sự "服务员！".',
            keyWords: [
              { word: '加', pinyin: 'jiā', meaning: 'thêm vào' },
              { word: '热水', pinyin: 'rèshuǐ', meaning: 'nước nóng' },
            ],
            topic: 'Nhà hàng & Ẩm thực',
            hskLevel: 'HSK 2',
            emoji: '🧑‍🍳',
          },
          'c_rest_6'
        ),
      ],
    },
    {
      id: 'deck_hospital',
      name: 'Bệnh viện & Sức khỏe',
      description: '6 từ vựng quan trọng khi đi khám bệnh, mô tả triệu chứng và uống thuốc.',
      topic: 'Bệnh viện & Sức khỏe',
      hskLevel: 'HSK 2',
      createdAt: now - 86400000,
      updatedAt: now - 86400000,
      cards: [
        createCard(
          {
            hanzi: '医生',
            pinyin: 'yīshēng',
            meaning: 'Bác sĩ',
            radical: '匚 (Phương) + 生 (Sinh: sự sống)',
            breakdown: '医 (y học, chữa bệnh) + 生 (người có học thức) — người chữa bệnh cứu người.',
            exampleHanzi: '医生，我今天不太舒服。',
            examplePinyin: 'Yīshēng, wǒ jīntiān bú tài shūfu.',
            exampleMeaning: 'Bác sĩ ơi, hôm nay tôi thấy không được khỏe lắm.',
            grammar: '不太 + Tính từ (không... lắm) dùng để diễn đạt nhẹ nhàng, tự nhiên.',
            keyWords: [
              { word: '今天', pinyin: 'jīntiān', meaning: 'hôm nay' },
              { word: '舒服', pinyin: 'shūfu', meaning: 'khỏe / dễ chịu' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 1',
            emoji: '👨‍⚕️',
          },
          'c_hosp_1'
        ),
        createCard(
          {
            hanzi: '感冒',
            pinyin: 'gǎnmào',
            meaning: 'Cảm cúm',
            radical: '心 (Tâm) + 日 (Nhật)',
            breakdown: '感 (cảm nhiễm) + 冒 (trúng gió lạnh) — bị cảm lạnh.',
            exampleHanzi: '天气冷了，注意别感冒。',
            examplePinyin: 'Tiānqì lěng le, zhùyì bié gǎnmào.',
            exampleMeaning: 'Trời lạnh rồi, chú ý đừng để bị cảm nhé.',
            grammar: '别 (bié) + Động từ biểu thị lời khuyên ngăn: "đừng...".',
            keyWords: [
              { word: '天气', pinyin: 'tiānqì', meaning: 'thời tiết' },
              { word: '冷', pinyin: 'lěng', meaning: 'lạnh' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 2',
            emoji: '🤧',
          },
          'c_hosp_2'
        ),
        createCard(
          {
            hanzi: '发烧',
            pinyin: 'fāshāo',
            meaning: 'Bị sốt',
            radical: '又 (Hựu) + 火 (Hỏa: lửa)',
            breakdown: '发 (phát ra) + 烧 (đốt cháy, nóng rực — có bộ Hỏa 火).',
            exampleHanzi: '我从昨天晚上开始发烧了。',
            examplePinyin: 'Wǒ cóng zuótiān wǎnshang kāishǐ fāshāo le.',
            exampleMeaning: 'Tôi bắt đầu bị sốt từ tối hôm qua rồi.',
            grammar: 'Cấu trúc: 从 + Mốc thời gian + 开始 (bắt đầu từ lúc...).',
            keyWords: [
              { word: '昨天晚上', pinyin: 'zuótiān wǎnshang', meaning: 'tối hôm qua' },
              { word: '开始', pinyin: 'kāishǐ', meaning: 'bắt đầu' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 2',
            emoji: '🤒',
          },
          'c_hosp_3'
        ),
        createCard(
          {
            hanzi: '头疼',
            pinyin: 'tóuténg',
            meaning: 'Đau đầu',
            radical: '大 (Đại) + 疒 (Nạch: bệnh tật)',
            breakdown: '头 (cái đầu) + 疼 (đau nhức — có bộ Nạch 疒 chỉ bệnh tật).',
            exampleHanzi: '医生，我今天觉得很头疼。',
            examplePinyin: 'Yīshēng, wǒ jīntiān juéde hěn tóuténg.',
            exampleMeaning: 'Bác sĩ ơi, hôm nay tôi cảm thấy rất đau đầu.',
            grammar: '觉得 (juéde) dùng để diễn tả cảm giác chủ quan của bản thân.',
            keyWords: [
              { word: '觉得', pinyin: 'juéde', meaning: 'cảm thấy' },
              { word: '很', pinyin: 'hěn', meaning: 'rất' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 2',
            emoji: '🤕',
          },
          'c_hosp_4'
        ),
        createCard(
          {
            hanzi: '吃药',
            pinyin: 'chīyào',
            meaning: 'Uống thuốc',
            radical: '口 (Khẩu) + 艹 (Thảo đầu)',
            breakdown: 'Tiếng Trung dùng 吃 (ăn) cho thuốc. 药 có bộ Thảo 艹 vì thuốc xưa làm từ thảo mộc.',
            exampleHanzi: '这个药每天吃三次，饭后吃。',
            examplePinyin: 'Zhège yào měitiān chī sāncì, fànhòu chī.',
            exampleMeaning: 'Thuốc này mỗi ngày uống ba lần, uống sau bữa ăn.',
            grammar: '饭后 (sau bữa ăn) đối lập với 饭前 (trước bữa ăn).',
            keyWords: [
              { word: '每天', pinyin: 'měitiān', meaning: 'mỗi ngày' },
              { word: '饭后', pinyin: 'fànhòu', meaning: 'sau bữa ăn' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 2',
            emoji: '💊',
          },
          'c_hosp_5'
        ),
        createCard(
          {
            hanzi: '挂号',
            pinyin: 'guàhào',
            meaning: 'Đăng ký khám bệnh',
            radical: '扌(Tài gẩy: tay) + 口 (Khẩu)',
            breakdown: '挂 (ghi tên/treo thẻ) + 号 (số thứ tự) — lấy số thứ tự khám bệnh.',
            exampleHanzi: '请问，挂号处在一楼吗？',
            examplePinyin: 'Qǐngwèn, guàhàochù zài yīlóu ma?',
            exampleMeaning: 'Xin hỏi, quầy đăng ký khám ở tầng 1 phải không?',
            grammar: 'Thêm 处 (chù) sau động từ tạo thành địa điểm: 挂号处 (quầy lấy số khám).',
            keyWords: [
              { word: '一楼', pinyin: 'yīlóu', meaning: 'tầng 1' },
              { word: '在', pinyin: 'zài', meaning: 'ở tại' },
            ],
            topic: 'Bệnh viện & Sức khỏe',
            hskLevel: 'HSK 3',
            emoji: '📋',
          },
          'c_hosp_6'
        ),
      ],
    },
  ];
}

function computeTopicProgress(decks: Deck[]): Record<string, TopicProgress> {
  const map: Record<string, TopicProgress> = {};
  for (const d of decks) {
    const topic = d.topic || d.name;
    if (!map[topic]) {
      map[topic] = {
        topic,
        totalCards: 0,
        masteredCards: 0,
        reviewCards: 0,
        percent: 0,
        updatedAt: Date.now(),
      };
    }
    for (const c of d.cards) {
      map[topic].totalCards++;
      if (c.status === 'mastered') map[topic].masteredCards++;
      if (c.status === 'review') map[topic].reviewCards++;
    }
  }
  for (const k of Object.keys(map)) {
    const item = map[k];
    item.percent = item.totalCards > 0 ? Math.round((item.masteredCards / item.totalCards) * 100) : 0;
  }
  return map;
}

function createDefaultLearningPayload(): UserLearningPayload {
  const decks = getStarterDecks();
  const today = getTodayKey();
  return {
    decks,
    favorite_cards: [],
    study_history: [],
    completed_lessons: [],
    in_progress_lessons: {},
    quiz_results: [],
    answer_logs: [],
    exercise_history: [],
    topic_progress: computeTopicProgress(decks),
    learning_level: {
      hskTarget: 'HSK 2',
      xp: 0,
      level: 1,
      updatedAt: Date.now(),
    },
    study_time: {
      totalStudySeconds: 0,
      streak: 1,
      lastStudyDate: today,
      dailyCounts: { [today]: 0 },
      updatedAt: Date.now(),
    },
    user_settings: {
      autoPlayAudio: false,
      uiSounds: true,
      showFrontEmoji: false,
      speechRate: 0.95,
      voiceType: 'standard',
      updatedAt: Date.now(),
    },
    updatedAt: Date.now(),
  };
}

// CRDT-style Smart Merge: Prevents overwriting newer data across devices & avoids duplicates
function smartMergePayloads(
  local: UserLearningPayload,
  remote: UserLearningPayload
): UserLearningPayload {
  // 1. Merge Decks & Cards (LWW by updatedAt, dedupe by id or hanzi within deck)
  const deckMap = new Map<string, Deck>();
  for (const rd of remote.decks || []) deckMap.set(rd.id, rd);
  for (const ld of local.decks || []) {
    const rd = deckMap.get(ld.id);
    if (!rd) {
      deckMap.set(ld.id, ld);
    } else {
      const cardMap = new Map<string, Flashcard>();
      for (const rc of rd.cards || []) cardMap.set(rc.id, rc);
      for (const lc of ld.cards || []) {
        const existingById = cardMap.get(lc.id);
        if (existingById) {
          if ((lc.updatedAt || 0) > (existingById.updatedAt || 0)) {
            cardMap.set(lc.id, lc);
          }
        } else {
          // Check duplicate hanzi in same deck
          const dup = Array.from(cardMap.values()).find((x) => x.hanzi === lc.hanzi);
          if (dup) {
            if ((lc.updatedAt || 0) > (dup.updatedAt || 0)) {
              cardMap.set(dup.id, { ...lc, id: dup.id });
            }
          } else {
            cardMap.set(lc.id, lc);
          }
        }
      }
      deckMap.set(ld.id, {
        ...(ld.updatedAt > rd.updatedAt ? ld : rd),
        cards: Array.from(cardMap.values()),
      });
    }
  }
  const mergedDecks = Array.from(deckMap.values()).sort((a, b) => b.createdAt - a.createdAt);

  // 2. Union by ID helper
  const unionById = <T extends { id: string }>(a: T[] = [], b: T[] = []): T[] => {
    const m = new Map<string, T>();
    for (const item of b) m.set(item.id, item);
    for (const item of a) if (!m.has(item.id)) m.set(item.id, item);
    return Array.from(m.values());
  };

  // 3. Merge in_progress_lessons (LWW)
  const inProgress: Record<string, InProgressLesson> = { ...(remote.in_progress_lessons || {}) };
  for (const [k, v] of Object.entries(local.in_progress_lessons || {})) {
    if (!inProgress[k] || v.updatedAt > inProgress[k].updatedAt) {
      inProgress[k] = v;
    }
  }

  // 4. Merge dailyCounts (take max per day)
  const dailyCounts: Record<string, number> = { ...(remote.study_time?.dailyCounts || {}) };
  for (const [d, c] of Object.entries(local.study_time?.dailyCounts || {})) {
    dailyCounts[d] = Math.max(dailyCounts[d] || 0, c);
  }

  // 5. Sync favorite_cards from merged cards
  const favSet = new Set<string>([
    ...(remote.favorite_cards || []),
    ...(local.favorite_cards || []),
  ]);
  for (const d of mergedDecks) {
    for (const c of d.cards) {
      if (c.isFavorite) favSet.add(c.id);
    }
  }

  const mergedXp = Math.max(local.learning_level?.xp || 0, remote.learning_level?.xp || 0);

  return {
    decks: mergedDecks,
    favorite_cards: Array.from(favSet),
    study_history: unionById(local.study_history, remote.study_history).slice(-100),
    completed_lessons: unionById(local.completed_lessons, remote.completed_lessons),
    in_progress_lessons: inProgress,
    quiz_results: unionById(local.quiz_results, remote.quiz_results).slice(-100),
    answer_logs: unionById(local.answer_logs, remote.answer_logs).slice(-300),
    exercise_history: unionById(local.exercise_history, remote.exercise_history).slice(-100),
    topic_progress: computeTopicProgress(mergedDecks),
    learning_level: {
      hskTarget:
        (local.learning_level?.updatedAt || 0) > (remote.learning_level?.updatedAt || 0)
          ? local.learning_level.hskTarget
          : remote.learning_level?.hskTarget || 'HSK 2',
      xp: mergedXp,
      level: Math.max(1, Math.floor(mergedXp / 100) + 1),
      updatedAt: Math.max(local.learning_level?.updatedAt || 0, remote.learning_level?.updatedAt || 0),
    },
    study_time: {
      totalStudySeconds: Math.max(
        local.study_time?.totalStudySeconds || 0,
        remote.study_time?.totalStudySeconds || 0
      ),
      streak: Math.max(local.study_time?.streak || 1, remote.study_time?.streak || 1),
      lastStudyDate:
        (local.study_time?.lastStudyDate || '') > (remote.study_time?.lastStudyDate || '')
          ? local.study_time.lastStudyDate
          : remote.study_time?.lastStudyDate || getTodayKey(),
      dailyCounts,
      updatedAt: Math.max(local.study_time?.updatedAt || 0, remote.study_time?.updatedAt || 0),
    },
    user_settings:
      (local.user_settings?.updatedAt || 0) > (remote.user_settings?.updatedAt || 0)
        ? local.user_settings
        : remote.user_settings || local.user_settings,
    updatedAt: Date.now(),
  };
}

// Scan legacy & guest localStorage data WITHOUT deleting it
function detectLocalGuestData(): {
  found: boolean;
  payload: UserLearningPayload | null;
  deckCount: number;
  cardCount: number;
  historyCount: number;
} {
  try {
    const guest = safeLoad<UserLearningPayload | null>(STORAGE_KEYS.GUEST_DATA, null);
    if (guest && Array.isArray(guest.decks) && guest.decks.length > 0) {
      const cardCount = guest.decks.reduce((acc, d) => acc + (d.cards?.length || 0), 0);
      return {
        found: true,
        payload: guest,
        deckCount: guest.decks.length,
        cardCount,
        historyCount: (guest.study_history?.length || 0) + (guest.quiz_results?.length || 0),
      };
    }

    // Check legacy v5 decks
    const legacyV5 = safeLoad<any[] | null>(STORAGE_KEYS.LEGACY_V5_DECKS, null);
    if (Array.isArray(legacyV5) && legacyV5.length > 0) {
      const convertedDecks: Deck[] = legacyV5.map((d) => ({
        id: d.id || makeId('deck'),
        name: d.name || 'Bộ thẻ cũ',
        description: d.description || '',
        topic: d.topic || d.name || 'Chung',
        hskLevel: d.hsk || d.hskLevel || 'HSK 1',
        createdAt: d.createdAt || Date.now(),
        updatedAt: Date.now(),
        cards: (d.cards || []).map((c: any) => ({
          id: c.id || makeId('card'),
          hanzi: c.hanzi || '',
          pinyin: c.pinyin || '',
          meaning: c.meaning || '',
          radical: c.radical || '',
          breakdown: c.breakdown || '',
          exampleHanzi: c.exampleHanzi || '',
          examplePinyin: c.examplePinyin || '',
          exampleMeaning: c.exampleMeaning || '',
          grammar: c.grammar || '',
          keyWords: c.keyWords || c.keywords || [],
          topic: d.name || 'Chung',
          hskLevel: c.hsk || c.hskLevel || 'HSK 1',
          emoji: c.emoji || '🀄',
          isFavorite: Boolean(c.isFavorite),
          status: c.needsReview ? 'review' : c.mastered ? 'mastered' : 'new',
          reviewCount: c.reviewCount || 0,
          updatedAt: c.lastReviewedAt || Date.now(),
        })),
      }));
      const base = createDefaultLearningPayload();
      base.decks = convertedDecks;
      base.topic_progress = computeTopicProgress(convertedDecks);
      return {
        found: true,
        payload: base,
        deckCount: convertedDecks.length,
        cardCount: convertedDecks.reduce((acc, d) => acc + d.cards.length, 0),
        historyCount: 0,
      };
    }
  } catch {
    // ignore
  }
  return { found: false, payload: null, deckCount: 0, cardCount: 0, historyCount: 0 };
}

// ============================================================================
// 9. INLINE WRITING WIDGET (84x84 MI-ZI-GE DIRECTLY ON BACK FACE)
// ============================================================================
function InlineWritingWidget({
  card,
  onExpand,
  onPracticed,
}: {
  card: Flashcard;
  onExpand: () => void;
  onPracticed: (hanzi: string) => void;
}) {
  const chars = useMemo(() => {
    const list = Array.from(card.hanzi).filter((c) => /[\u4e00-\u9fff]/.test(c));
    return list.length > 0 ? list : Array.from(card.hanzi);
  }, [card.hanzi]);

  const [selectedChar, setSelectedChar] = useState(chars[0] || '汉');
  const [animating, setAnimating] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const writerBoxRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    setSelectedChar(chars[0] || '汉');
    setAnimating(false);
    clearCanvas();
  }, [card.id, chars]);

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, c.width, c.height);
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return { x: 0, y: 0 };
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };

  const runStrokeAnimation = (e: React.MouseEvent) => {
    e.stopPropagation();
    setAnimating(true);
    onPracticed(selectedChar);

    const mountAndAnimate = () => {
      try {
        const HW = typeof window !== 'undefined' ? (window as any).HanziWriter : null;
        if (!HW || !writerBoxRef.current) {
          setAnimating(false);
          return;
        }
        writerBoxRef.current.innerHTML = '';
        const writer = HW.create(writerBoxRef.current, selectedChar, {
          width: 84,
          height: 84,
          padding: 4,
          strokeColor: '#1B5E3F',
          radicalColor: '#C84B31',
          outlineColor: '#D6CFC2',
          showOutline: true,
          showCharacter: false,
          strokeAnimationSpeed: 1.1,
          delayBetweenStrokes: 160,
        });
        writer.animateCharacter({
          onComplete: () => window.setTimeout(() => setAnimating(false), 500),
        });
      } catch {
        setAnimating(false);
      }
    };

    if (typeof window !== 'undefined' && (window as any).HanziWriter) {
      window.setTimeout(mountAndAnimate, 40);
      return;
    }

    if (typeof document !== 'undefined') {
      const existing = document.querySelector('script[data-hw="1"]');
      if (existing) {
        existing.addEventListener('load', mountAndAnimate);
        existing.addEventListener('error', () => setAnimating(false));
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hanzi-writer@3.5/dist/hanzi-writer.min.js';
      s.async = true;
      s.setAttribute('data-hw', '1');
      s.onload = mountAndAnimate;
      s.onerror = () => setAnimating(false);
      document.head.appendChild(s);
    }
  };

  const stopBubble = (e: React.SyntheticEvent) => e.stopPropagation();
  const shortRadical = card.radical.split('+')[0]?.trim() || card.radical;

  return (
    <div
      onPointerDown={stopBubble}
      onTouchStart={stopBubble}
      onMouseDown={stopBubble}
      onClick={stopBubble}
      className="bg-[#FAF7F2] rounded-2xl border border-[#EBE4D8] p-2 flex items-center gap-2.5 shrink-0"
    >
      <div className="relative w-[84px] h-[84px] shrink-0 rounded-xl border-2 border-[#C84B31]/40 bg-[#FFFDF9] overflow-hidden shadow-inner">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 84 84">
          <line x1="42" y1="0" x2="42" y2="84" stroke="#E5DDD0" strokeDasharray="3 3" strokeWidth="1" />
          <line x1="0" y1="42" x2="84" y2="42" stroke="#E5DDD0" strokeDasharray="3 3" strokeWidth="1" />
          <line x1="0" y1="0" x2="84" y2="84" stroke="#EFE8DC" strokeDasharray="3 3" strokeWidth="0.8" />
          <line x1="84" y1="0" x2="0" y2="84" stroke="#EFE8DC" strokeDasharray="3 3" strokeWidth="0.8" />
        </svg>

        {animating ? (
          <div ref={writerBoxRef} className="relative z-20 w-[84px] h-[84px]" />
        ) : (
          <>
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none">
              <span className="text-[56px] leading-none font-serif text-[#1F2933]/15">
                {selectedChar}
              </span>
            </div>
            <canvas
              ref={canvasRef}
              width={84}
              height={84}
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                const { x, y } = getCoords(e);
                drawingRef.current = true;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.strokeStyle = '#1F2933';
                ctx.lineWidth = 4.5;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
              }}
              onPointerMove={(e) => {
                e.stopPropagation();
                if (!drawingRef.current) return;
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                const { x, y } = getCoords(e);
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                if (drawingRef.current) onPracticed(selectedChar);
                drawingRef.current = false;
              }}
              onPointerCancel={() => {
                drawingRef.current = false;
              }}
              className="relative z-10 w-full h-full cursor-crosshair"
            />
          </>
        )}
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between h-[84px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {chars.map((ch, idx) => (
            <button
              key={`${ch}-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedChar(ch);
                setAnimating(false);
                clearCanvas();
                speakChinese(ch, { rate: 0.9 });
              }}
              className={`w-6 h-6 rounded-lg font-bold text-xs border shrink-0 ${
                selectedChar === ch
                  ? 'bg-[#1B5E3F] text-white border-[#14472F]'
                  : 'bg-white text-[#1F2933] border-[#EBE4D8]'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>

        <div className="text-[10px] text-[#5E6B73] truncate font-medium">
          Bộ thủ: <span className="font-bold text-[#C84B31]">{shortRadical}</span>
        </div>

        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={runStrokeAnimation}
            className="py-1.5 px-1 rounded-xl bg-[#1B5E3F] text-white text-[10px] font-bold flex items-center justify-center gap-0.5 active:scale-95"
          >
            <Play className="w-3 h-3 shrink-0" /> Xem nét
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setAnimating(false);
              clearCanvas();
            }}
            className="py-1.5 px-1 rounded-xl bg-[#FBECE8] text-[#C84B31] text-[10px] font-bold flex items-center justify-center gap-0.5 active:scale-95"
          >
            <RotateCw className="w-3 h-3 shrink-0" /> Xóa
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onExpand();
            }}
            className="py-1.5 px-1 rounded-xl bg-white border border-[#EBE4D8] text-[#1F2933] text-[10px] font-bold flex items-center justify-center gap-0.5 active:scale-95"
          >
            <Maximize2 className="w-3 h-3 shrink-0" /> Phóng to
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 10. FULL-SIZE WRITING MODAL (220x220) & SPEAKING PRACTICE
// ============================================================================
function FullWritingContent({ hanzi }: { hanzi: string }) {
  const chars = useMemo(() => {
    const list = Array.from(hanzi).filter((c) => /[\u4e00-\u9fff]/.test(c));
    return list.length > 0 ? list : Array.from(hanzi);
  }, [hanzi]);

  const [selectedChar, setSelectedChar] = useState(chars[0] || '汉');
  const [showGuide, setShowGuide] = useState(true);
  const [animating, setAnimating] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const writerRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef(false);

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, c.width, c.height);
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return { x: 0, y: 0 };
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };

  const animateStrokes = () => {
    setAnimating(true);
    const run = () => {
      try {
        const HW = typeof window !== 'undefined' ? (window as any).HanziWriter : null;
        if (!HW || !writerRef.current) return setAnimating(false);
        writerRef.current.innerHTML = '';
        const writer = HW.create(writerRef.current, selectedChar, {
          width: 220,
          height: 220,
          padding: 14,
          strokeColor: '#1B5E3F',
          radicalColor: '#C84B31',
          outlineColor: '#D6CFC2',
          showOutline: showGuide,
          showCharacter: false,
          strokeAnimationSpeed: 1,
          delayBetweenStrokes: 200,
        });
        writer.animateCharacter({
          onComplete: () => window.setTimeout(() => setAnimating(false), 600),
        });
      } catch {
        setAnimating(false);
      }
    };
    if (typeof window !== 'undefined' && (window as any).HanziWriter) {
      window.setTimeout(run, 40);
    } else if (typeof document !== 'undefined') {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hanzi-writer@3.5/dist/hanzi-writer.min.js';
      s.async = true;
      s.onload = run;
      s.onerror = () => setAnimating(false);
      document.head.appendChild(s);
    }
  };

  return (
    <div className="space-y-3.5 text-center">
      <div className="flex items-center justify-center gap-2 flex-wrap">
        {chars.map((ch, idx) => (
          <button
            key={`${ch}-${idx}`}
            onClick={() => {
              setSelectedChar(ch);
              setAnimating(false);
              clearCanvas();
              speakChinese(ch, { rate: 0.9 });
            }}
            className={`w-10 h-10 rounded-xl font-bold text-lg border ${
              selectedChar === ch
                ? 'bg-[#1B5E3F] text-white border-[#14472F]'
                : 'bg-[#FAF7F2] text-[#1F2933] border-[#EBE4D8]'
            }`}
          >
            {ch}
          </button>
        ))}
      </div>

      <div className="relative w-[220px] h-[220px] mx-auto rounded-2xl border-2 border-[#C84B31]/45 bg-[#FFFDF9] overflow-hidden shadow-inner">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 220 220">
          <line x1="110" y1="0" x2="110" y2="220" stroke="#E5DDD0" strokeDasharray="5 5" strokeWidth="1.2" />
          <line x1="0" y1="110" x2="220" y2="110" stroke="#E5DDD0" strokeDasharray="5 5" strokeWidth="1.2" />
          <line x1="0" y1="0" x2="220" y2="220" stroke="#EFE8DC" strokeDasharray="5 5" strokeWidth="1" />
          <line x1="220" y1="0" x2="0" y2="220" stroke="#EFE8DC" strokeDasharray="5 5" strokeWidth="1" />
        </svg>
        {animating ? (
          <div ref={writerRef} className="relative z-20 w-[220px] h-[220px]" />
        ) : (
          <>
            {showGuide && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none">
                <span className="text-[152px] leading-none font-serif text-[#1F2933]/12">
                  {selectedChar}
                </span>
              </div>
            )}
            <canvas
              ref={canvasRef}
              width={220}
              height={220}
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                const { x, y } = getCoords(e);
                drawingRef.current = true;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.strokeStyle = '#1F2933';
                ctx.lineWidth = 8;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current) return;
                const ctx = canvasRef.current?.getContext('2d');
                if (!ctx) return;
                const { x, y } = getCoords(e);
                ctx.lineTo(x, y);
                ctx.stroke();
              }}
              onPointerUp={() => (drawingRef.current = false)}
              onPointerCancel={() => (drawingRef.current = false)}
              className="relative z-10 w-full h-full cursor-crosshair"
            />
          </>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={animateStrokes}
          className="py-2.5 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold flex items-center justify-center gap-1"
        >
          <Play className="w-3.5 h-3.5" /> Xem nét
        </button>
        <button
          onClick={() => setShowGuide((g) => !g)}
          className="py-2.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[#1F2933] text-xs font-bold"
        >
          {showGuide ? 'Ẩn nét mờ' : 'Hiện nét mờ'}
        </button>
        <button
          onClick={() => {
            setAnimating(false);
            clearCanvas();
          }}
          className="py-2.5 rounded-xl bg-[#FBECE8] text-[#C84B31] text-xs font-bold flex items-center justify-center gap-1"
        >
          <RotateCw className="w-3.5 h-3.5" /> Xóa nét
        </button>
      </div>
    </div>
  );
}

function SpeakingPracticeContent({
  card,
  onResult,
}: {
  card: Flashcard;
  onResult: (score: number) => void;
}) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const recRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const toggleMic = () => {
    setNotice('');
    if (listening) {
      try {
        recRef.current?.stop?.();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SR =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (!SR) {
      setNotice('Trình duyệt không hỗ trợ SpeechRecognition. Hãy bấm Nghe mẫu và đọc nhại theo nhé!');
      return;
    }

    try {
      const rec = new SR();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => {
        setListening(true);
        setTranscript('');
        setScore(null);
      };
      rec.onresult = (ev: any) => {
        const text = ev?.results?.[0]?.[0]?.transcript || '';
        setTranscript(text);
        const s = calcHanziSimilarity(text, card.hanzi);
        setScore(s);
        onResult(s);
      };
      rec.onerror = () => {
        setListening(false);
        setNotice('Không thu được giọng nói. Hãy cấp quyền Micro và thử lại.');
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setNotice('Không thể bật Micro trên thiết bị này.');
    }
  };

  return (
    <div className="space-y-4 text-center">
      <div className="bg-[#FAF7F2] rounded-2xl p-4 border border-[#EBE4D8]">
        <div className="text-3xl font-bold text-[#1F2933]">{card.hanzi}</div>
        <div className="text-base font-semibold text-[#C84B31] mt-1">{card.pinyin}</div>
        <div className="flex items-center justify-center gap-2 mt-3">
          <button
            onClick={() => speakChinese(card.hanzi, { rate: 0.95 })}
            className="px-3 py-1.5 rounded-xl bg-[#E8F3ED] text-[#1B5E3F] text-xs font-bold flex items-center gap-1"
          >
            <Volume2 className="w-3.5 h-3.5" /> Nghe mẫu
          </button>
          <button
            onClick={() => speakChinese(card.hanzi, { rate: 0.65 })}
            className="px-3 py-1.5 rounded-xl bg-white border border-[#EBE4D8] text-[#1F2933] text-xs font-bold flex items-center gap-1"
          >
            <Turtle className="w-3.5 h-3.5" /> Nghe chậm
          </button>
        </div>
      </div>

      <button
        onClick={toggleMic}
        className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center text-white shadow-md transition-all active:scale-95 ${
          listening ? 'bg-[#C84B31] ring-8 ring-[#C84B31]/20 animate-pulse' : 'bg-[#1B5E3F]'
        }`}
      >
        <Mic className="w-8 h-8" />
      </button>

      <p className="text-xs font-semibold text-[#5E6B73]">
        {listening ? 'Đang nghe tiếng Trung (zh-CN)...' : 'Chạm micro để đọc và chấm điểm phát âm'}
      </p>

      {notice && (
        <div className="p-3 rounded-2xl bg-[#FBECE8] text-[#C84B31] text-xs font-medium">
          {notice}
        </div>
      )}

      {transcript && score !== null && (
        <div className="p-3.5 rounded-2xl bg-[#E8F3ED] border border-[#CBE4D5] space-y-1">
          <div className="text-xs text-[#5E6B73]">Bạn vừa đọc:</div>
          <div className="text-xl font-bold text-[#1F2933]">{transcript}</div>
          <div className="text-sm font-bold text-[#1B5E3F]">Độ chính xác: {score}%</div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 11. STUDY VIEW (100dvh SINGLE-SCREEN FLASHCARD 3D + SWIPE + INLINE WRITING)
// ============================================================================
function StudyView({
  decks,
  selectedDeckId,
  setSelectedDeckId,
  inProgressMap,
  reviewMode,
  setReviewMode,
  reviewCards,
  settings,
  onSwipeDecision,
  onUndoSwipe,
  onToggleFavorite,
  onLogExercise,
  onUpdateInProgress,
}: {
  decks: Deck[];
  selectedDeckId: string;
  setSelectedDeckId: (id: string) => void;
  inProgressMap: Record<string, InProgressLesson>;
  reviewMode: boolean;
  setReviewMode: (v: boolean) => void;
  reviewCards: Flashcard[];
  settings: UserSettings;
  onSwipeDecision: (card: Flashcard, dir: 'left' | 'right', isReview: boolean, deckId: string, isLastCard: boolean) => void;
  onUndoSwipe: (undo: UndoAction) => void;
  onToggleFavorite: (cardId: string) => void;
  onLogExercise: (type: 'writing' | 'speaking', hanzi: string, score?: number) => void;
  onUpdateInProgress: (deckId: string, cardIndex: number) => void;
}) {
  const activeDeck = decks.find((d) => d.id === selectedDeckId) || decks[0];
  const cards = reviewMode ? reviewCards : activeDeck?.cards || [];

  const [index, setIndex] = useState(() => {
    if (!reviewMode && activeDeck && inProgressMap[activeDeck.id]) {
      return Math.min(inProgressMap[activeDeck.id].cardIndex, Math.max(0, activeDeck.cards.length - 1));
    }
    return 0;
  });
  const [isFlipped, setIsFlipped] = useState(false);
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);

  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);
  const lastTapRef = useRef(0);

  const safeIndex = cards.length > 0 ? Math.min(index, cards.length - 1) : 0;
  const currentCard = cards[safeIndex] || null;

  useEffect(() => {
    if (!reviewMode && activeDeck && inProgressMap[activeDeck.id]) {
      setIndex(Math.min(inProgressMap[activeDeck.id].cardIndex, Math.max(0, activeDeck.cards.length - 1)));
    } else {
      setIndex(0);
    }
    setIsFlipped(false);
    setDrawer(null);
    setDragX(0);
  }, [selectedDeckId, reviewMode]);

  useEffect(() => {
    if (settings.autoPlayAudio && currentCard) {
      speakChinese(currentCard.hanzi, { rate: settings.speechRate });
    }
  }, [currentCard?.id, settings.autoPlayAudio, settings.speechRate]);

  const commitSwipe = useCallback(
    (dir: 'left' | 'right') => {
      if (!currentCard || !activeDeck) return;
      stopChineseAudio();
      const isLastCard = safeIndex + 1 >= cards.length;
      setUndoStack((prev) => [
        ...prev.slice(-10),
        {
          cardId: currentCard.id,
          prevStatus: currentCard.status,
          prevReviewCount: currentCard.reviewCount,
          prevIndex: safeIndex,
        },
      ]);
      onSwipeDecision(currentCard, dir, reviewMode, activeDeck.id, isLastCard);
      setIsFlipped(false);
      setDrawer(null);
      setDragX(0);
      const nextIdx = !reviewMode
        ? safeIndex + 1 < cards.length
          ? safeIndex + 1
          : 0
        : safeIndex >= cards.length - 1
        ? 0
        : safeIndex;
      setIndex(nextIdx);
      if (!reviewMode) {
        onUpdateInProgress(activeDeck.id, nextIdx);
      }
    },
    [currentCard, activeDeck, safeIndex, cards.length, onSwipeDecision, reviewMode, onUpdateInProgress]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (drawer || !currentCard) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitSwipe('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitSwipe('right');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer, currentCard, commitSwipe]);

  const handleCardTap = () => {
    if (!currentCard) return;
    if (!isFlipped) {
      playUiSound('flip', settings.uiSounds);
      setIsFlipped(true);
    } else {
      const now = Date.now();
      if (now - lastTapRef.current < 350) {
        playUiSound('flip', settings.uiSounds);
        setIsFlipped(false);
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
      }
    }
  };

  const handleUndo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));
    onUndoSwipe(last);
    setIndex(last.prevIndex);
    setIsFlipped(false);
  };

  if (!currentCard) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-[#E8F3ED] text-[#1B5E3F] flex items-center justify-center text-3xl">
          🎉
        </div>
        <h3 className="text-lg font-bold text-[#1F2933]">
          {reviewMode ? 'Tuyệt vời! Không còn thẻ cần ôn tập' : 'Bộ thẻ này chưa có thẻ nào'}
        </h3>
        <p className="text-xs text-[#5E6B73]">
          {reviewMode
            ? 'Bạn đã hoàn thành toàn bộ danh sách ôn tập. Hãy chuyển sang học bộ thẻ mới!'
            : 'Hãy vào tab Tạo thẻ để thêm từ vựng mới nhé.'}
        </p>
        {reviewMode && (
          <button
            onClick={() => setReviewMode(false)}
            className="px-5 py-2.5 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold"
          >
            Quay lại học bộ thẻ
          </button>
        )}
      </div>
    );
  }

  const swipeDirection = dragX < -30 ? 'left' : dragX > 30 ? 'right' : null;
  const progressPct = Math.round(((safeIndex + 1) / cards.length) * 100);

  return (
    <div className="flex-1 min-h-0 flex flex-col px-3 pt-2 pb-2 overflow-hidden">
      {/* Compact Deck Selector */}
      <div className="shrink-0 flex items-center justify-between gap-2 mb-1.5">
        {reviewMode ? (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FBECE8] border border-[#F5D3C9] text-xs font-bold text-[#C84B31] flex-1 min-w-0">
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Đang ôn tập ({cards.length} thẻ)</span>
            <button onClick={() => setReviewMode(false)} className="ml-auto text-[11px] underline shrink-0">
              Thoát
            </button>
          </div>
        ) : (
          <select
            value={activeDeck?.id || ''}
            onChange={(e) => setSelectedDeckId(e.target.value)}
            className="flex-1 min-w-0 bg-white border border-[#EBE4D8] rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#1F2933] focus:outline-none focus:border-[#1B5E3F]"
          >
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.cards.length})
              </option>
            ))}
          </select>
        )}
        <span className="text-xs font-bold text-[#1B5E3F] bg-[#E8F3ED] px-2.5 py-1.5 rounded-xl shrink-0">
          {safeIndex + 1}/{cards.length}
        </span>
      </div>

      {/* Thin progress bar */}
      <div className="shrink-0 h-1.5 w-full bg-[#EBE4D8] rounded-full overflow-hidden mb-2">
        <div
          className="h-full bg-[#1B5E3F] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* 3D Flashcard */}
      <div className="flex-1 min-h-0 relative perspective-1000 flex items-center justify-center">
        {swipeDirection === 'left' && (
          <div className="absolute top-3 left-3 z-30 px-3 py-1.5 rounded-xl bg-[#C84B31] text-white text-xs font-bold shadow-md pointer-events-none">
            🔄 Lưu vào Ôn tập
          </div>
        )}
        {swipeDirection === 'right' && (
          <div className="absolute top-3 right-3 z-30 px-3 py-1.5 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold shadow-md pointer-events-none">
            ✅ Giữ nguyên / Đã thuộc
          </div>
        )}

        <div
          onPointerDown={(e) => {
            startXRef.current = e.clientX;
            movedRef.current = false;
            setIsDragging(true);
          }}
          onPointerMove={(e) => {
            if (!isDragging) return;
            const dx = e.clientX - startXRef.current;
            if (Math.abs(dx) > 12) movedRef.current = true;
            setDragX(dx);
          }}
          onPointerUp={() => {
            if (!isDragging) return;
            setIsDragging(false);
            if (dragX < -85) {
              commitSwipe('left');
            } else if (dragX > 85) {
              commitSwipe('right');
            } else {
              setDragX(0);
              if (!movedRef.current) handleCardTap();
            }
          }}
          onPointerCancel={() => {
            setIsDragging(false);
            setDragX(0);
          }}
          style={{
            transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
            transition: isDragging ? 'none' : 'transform 220ms ease-out',
            touchAction: 'pan-y',
          }}
          className="w-full h-full relative"
        >
          <div
            className={`w-full h-full relative transform-style-3d flip-transition ${
              isFlipped ? 'rotate-y-180' : ''
            }`}
          >
            {/* FRONT FACE */}
            <div
              className={`absolute inset-0 backface-hidden bg-white rounded-3xl shadow-md border-2 flex flex-col items-center justify-between p-5 ${
                swipeDirection === 'left'
                  ? 'border-[#C84B31]'
                  : swipeDirection === 'right'
                  ? 'border-[#1B5E3F]'
                  : 'border-[#EBE4D8]'
              }`}
            >
              <div className="w-full flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-full bg-[#FAF7F2] border border-[#EBE4D8] text-[11px] font-bold text-[#5E6B73]">
                  {currentCard.hskLevel}
                </span>
                <div className="flex items-center gap-1.5">
                  {currentCard.status === 'review' && (
                    <span className="px-2.5 py-1 rounded-full bg-[#FBECE8] text-[11px] font-bold text-[#C84B31]">
                      Cần ôn
                    </span>
                  )}
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(currentCard.id);
                    }}
                    className={`p-1.5 rounded-full border ${
                      currentCard.isFavorite
                        ? 'bg-amber-50 border-amber-300 text-amber-500'
                        : 'bg-[#FAF7F2] border-[#EBE4D8] text-[#5E6B73]'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${currentCard.isFavorite ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center text-center space-y-3">
                {settings.showFrontEmoji && <div className="text-4xl">{currentCard.emoji || '🀄'}</div>}
                <div className="text-6xl sm:text-7xl font-bold text-[#1F2933] tracking-wide">
                  {currentCard.hanzi}
                </div>
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    speakChinese(currentCard.hanzi, { rate: settings.speechRate });
                  }}
                  className="mt-2 px-4 py-2 rounded-full bg-[#E8F3ED] text-[#1B5E3F] text-xs font-bold flex items-center gap-1.5 active:scale-95"
                >
                  <Volume2 className="w-4 h-4" /> Phát âm
                </button>
              </div>

              <div className="text-[11px] text-[#5E6B73] font-medium">
                Chạm 1 lần để xem nghĩa & cách viết
              </div>
            </div>

            {/* BACK FACE (FITS 100dvh, NO SCROLL) */}
            <div
              className={`absolute inset-0 backface-hidden rotate-y-180 bg-white rounded-3xl shadow-md border-2 p-3.5 flex flex-col justify-between overflow-hidden ${
                swipeDirection === 'left'
                  ? 'border-[#C84B31]'
                  : swipeDirection === 'right'
                  ? 'border-[#1B5E3F]'
                  : 'border-[#EBE4D8]'
              }`}
            >
              {/* Main Header + Favorite Star */}
              <div className="relative text-center shrink-0 pt-0.5">
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(currentCard.id);
                  }}
                  className={`absolute right-0 top-0 p-1.5 rounded-full border ${
                    currentCard.isFavorite
                      ? 'bg-amber-50 border-amber-300 text-amber-500'
                      : 'bg-[#FAF7F2] border-[#EBE4D8] text-[#5E6B73]'
                  }`}
                >
                  <Star className={`w-4 h-4 ${currentCard.isFavorite ? 'fill-amber-400' : ''}`} />
                </button>
                <div className="text-3xl sm:text-4xl font-bold text-[#1F2933] leading-tight">
                  {currentCard.hanzi}
                </div>
                <div className="text-base font-bold text-[#C84B31] mt-0.5">{currentCard.pinyin}</div>
                <div className="text-base font-bold text-[#1B5E3F] mt-0.5 line-clamp-1">
                  {currentCard.meaning}
                </div>
              </div>

              {/* 5-Button Audio Bar */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="grid grid-cols-5 gap-1 shrink-0"
              >
                <button
                  onClick={() => speakChinese(currentCard.hanzi, { rate: settings.speechRate })}
                  className="py-1.5 rounded-xl bg-[#E8F3ED] text-[#1B5E3F] text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 active:scale-95"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Chuẩn</span>
                </button>
                <button
                  onClick={() => speakChinese(currentCard.hanzi, { rate: 0.65 })}
                  className="py-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[#1F2933] text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 active:scale-95"
                >
                  <Turtle className="w-3.5 h-3.5" />
                  <span>Chậm</span>
                </button>
                <button
                  onClick={() => speakChinese(currentCard.hanzi, { rate: 0.85, spellChars: true })}
                  className="py-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[#1F2933] text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 active:scale-95"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Tách chữ</span>
                </button>
                <button
                  onClick={() => speakChinese(currentCard.hanzi, { rate: 0.9, repeat: 3 })}
                  className="py-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[#1F2933] text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 active:scale-95"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>Lặp x3</span>
                </button>
                <button
                  onClick={() => setDrawer('speaking')}
                  className="py-1.5 rounded-xl bg-[#FBECE8] text-[#C84B31] text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 active:scale-95"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Tập nói</span>
                </button>
              </div>

              {/* Inline Writing Widget (84x84) */}
              <InlineWritingWidget
                card={currentCard}
                onExpand={() => setDrawer('writing')}
                onPracticed={(ch) => onLogExercise('writing', ch)}
              />

              {/* 3 Hidden Feature Chips */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="grid grid-cols-3 gap-1.5 shrink-0"
              >
                <button
                  onClick={() => setDrawer('radicals')}
                  className="py-2 px-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[10px] font-bold text-[#1F2933] truncate active:scale-95"
                >
                  🧩 Bộ thủ
                </button>
                <button
                  onClick={() => setDrawer('example')}
                  className="py-2 px-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[10px] font-bold text-[#1F2933] truncate active:scale-95"
                >
                  💬 Ví dụ
                </button>
                <button
                  onClick={() => setDrawer('illustration')}
                  className="py-2 px-1.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-[10px] font-bold text-[#1F2933] truncate active:scale-95"
                >
                  🖼️ Minh họa
                </button>
              </div>

              <div className="text-[10px] text-center text-[#5E6B73] shrink-0">
                Chạm 2 lần để lật về mặt trước
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Single Thin Hint Row Below Card */}
      <div className="shrink-0 mt-2 flex items-center justify-between text-[11px] font-bold px-1">
        <button
          onClick={() => commitSwipe('left')}
          className="text-[#C84B31] flex items-center gap-0.5 active:scale-95"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Ôn tập
        </button>

        <button
          onClick={handleUndo}
          disabled={undoStack.length === 0}
          className="px-3 py-1 rounded-full bg-white border border-[#EBE4D8] text-[#1F2933] flex items-center gap-1 disabled:opacity-40 active:scale-95"
        >
          <Undo2 className="w-3 h-3" /> Hoàn tác
        </button>

        <button
          onClick={() => commitSwipe('right')}
          className="text-[#1B5E3F] flex items-center gap-0.5 active:scale-95"
        >
          Đã thuộc <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Sheet Drawer */}
      {drawer && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center"
          onClick={() => setDrawer(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-3xl p-5 max-h-[82dvh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-3">
              <div className="font-bold text-sm text-[#1F2933]">
                {drawer === 'radicals' && '🧩 Bộ thủ & Cấu tạo chữ'}
                {drawer === 'example' && '💬 Câu ví dụ & Ngữ pháp'}
                {drawer === 'illustration' && '🖼️ Minh họa ghi nhớ'}
                {drawer === 'writing' && '✍️ Luyện viết chữ Hán phóng to'}
                {drawer === 'speaking' && '🎙️ Luyện phát âm tiếng Trung'}
              </div>
              <button onClick={() => setDrawer(null)} className="p-1.5 rounded-full bg-[#FAF7F2]">
                <X className="w-4 h-4" />
              </button>
            </div>

            {drawer === 'radicals' && (
              <div className="space-y-3 text-left">
                <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8]">
                  <div className="text-[11px] font-bold text-[#C84B31] uppercase">Bộ thủ chính</div>
                  <div className="text-sm font-bold text-[#1F2933] mt-1">{currentCard.radical}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8]">
                  <div className="text-[11px] font-bold text-[#1B5E3F] uppercase">Phân tích cấu tạo</div>
                  <div className="text-xs text-[#1F2933] leading-relaxed mt-1">{currentCard.breakdown}</div>
                </div>
              </div>
            )}

            {drawer === 'example' && (
              <div className="space-y-3 text-left">
                <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-base font-bold text-[#1F2933]">{currentCard.exampleHanzi}</div>
                    <button
                      onClick={() => speakChinese(currentCard.exampleHanzi, { rate: 0.9 })}
                      className="p-2 rounded-xl bg-[#E8F3ED] text-[#1B5E3F] shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-[#C84B31]">{currentCard.examplePinyin}</div>
                  <div className="text-xs text-[#1B5E3F] font-medium">{currentCard.exampleMeaning}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#E8F3ED]/60 border border-[#CBE4D5]">
                  <div className="text-[11px] font-bold text-[#1B5E3F] uppercase">Ghi chú ngữ pháp</div>
                  <div className="text-xs text-[#1F2933] leading-relaxed mt-1">{currentCard.grammar}</div>
                </div>
                {currentCard.keyWords.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {currentCard.keyWords.map((kw, idx) => (
                      <button
                        key={idx}
                        onClick={() => speakChinese(kw.word, { rate: 0.9 })}
                        className="p-2.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-left"
                      >
                        <div className="text-sm font-bold text-[#1F2933]">{kw.word}</div>
                        <div className="text-[11px] text-[#C84B31]">{kw.pinyin}</div>
                        <div className="text-[11px] text-[#5E6B73]">{kw.meaning}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {drawer === 'illustration' && (
              <div className="text-center space-y-3 py-2">
                <div className="w-44 h-44 mx-auto rounded-3xl bg-gradient-to-br from-[#E8F3ED] to-[#FAF7F2] border border-[#EBE4D8] flex flex-col items-center justify-center shadow-inner">
                  <div className="text-6xl mb-2">{currentCard.emoji || '🀄'}</div>
                  <div className="text-xl font-bold text-[#1B5E3F]">{currentCard.hanzi}</div>
                  <div className="text-xs font-semibold text-[#C84B31]">{currentCard.pinyin}</div>
                </div>
                <p className="text-xs text-[#5E6B73] px-4">{currentCard.meaning}</p>
              </div>
            )}

            {drawer === 'writing' && <FullWritingContent hanzi={currentCard.hanzi} />}
            {drawer === 'speaking' && (
              <SpeakingPracticeContent
                card={currentCard}
                onResult={(s) => onLogExercise('speaking', currentCard.hanzi, s)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 12. CREATE TAB (AI GEMINI + MANUAL + BULK)
// ============================================================================
function CreateView({
  decks,
  onAddCards,
  showToast,
}: {
  decks: Deck[];
  onAddCards: (deckId: string, newCards: Flashcard[]) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [mode, setMode] = useState<'ai' | 'manual'>('ai');
  const [targetDeckId, setTargetDeckId] = useState(decks[0]?.id || '');
  const [prompt, setPrompt] = useState('');
  const [hsk, setHsk] = useState('HSK 2');
  const [count, setCount] = useState(5);
  const [loading, setLoading] = useState(false);

  const [hanzi, setHanzi] = useState('');
  const [pinyin, setPinyin] = useState('');
  const [meaning, setMeaning] = useState('');
  const [exampleHanzi, setExampleHanzi] = useState('');
  const [exampleMeaning, setExampleMeaning] = useState('');
  const [bulkText, setBulkText] = useState('');

  const destId = targetDeckId || decks[0]?.id || '';
  const destDeck = decks.find((d) => d.id === destId) || decks[0];

  const handleGenerateAI = async () => {
    if (!prompt.trim()) return showToast('Vui lòng nhập chủ đề hoặc tình huống', 'error');
    setLoading(true);
    try {
      const payload = {
        contents: [
          {
            parts: [
              {
                text: `Tạo ${count} flashcard học tiếng Trung giao tiếp trình độ ${hsk} về chủ đề: "${prompt}". Trả về JSON array với các trường: hanzi, pinyin, meaning (tiếng Việt), radical, breakdown (tiếng Việt), exampleHanzi, examplePinyin, exampleMeaning (tiếng Việt), grammar (tiếng Việt), emoji.`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                hanzi: { type: 'STRING' },
                pinyin: { type: 'STRING' },
                meaning: { type: 'STRING' },
                radical: { type: 'STRING' },
                breakdown: { type: 'STRING' },
                exampleHanzi: { type: 'STRING' },
                examplePinyin: { type: 'STRING' },
                exampleMeaning: { type: 'STRING' },
                grammar: { type: 'STRING' },
                emoji: { type: 'STRING' },
              },
            },
          },
        },
      };
      const res = await callGeminiFlash(payload);
      const rawText = res?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) throw new Error('Empty AI');
      const parsed = JSON.parse(rawText);
      const cards: Flashcard[] = parsed.map((item: any) =>
        createCard(
          {
            hanzi: item.hanzi || '你好',
            pinyin: item.pinyin || 'nǐ hǎo',
            meaning: item.meaning || 'Xin chào',
            radical: item.radical || 'Bộ thủ cơ bản',
            breakdown: item.breakdown || 'Từ vựng giao tiếp.',
            exampleHanzi: item.exampleHanzi || item.hanzi || '',
            examplePinyin: item.examplePinyin || item.pinyin || '',
            exampleMeaning: item.exampleMeaning || item.meaning || '',
            grammar: item.grammar || 'Dùng trong giao tiếp hằng ngày.',
            keyWords: [],
            topic: destDeck?.topic || prompt,
            hskLevel: hsk,
            emoji: item.emoji || '🀄',
          },
          makeId('ai')
        )
      );
      onAddCards(destId, cards);
      setPrompt('');
    } catch {
      showToast('Không thể kết nối AI lúc này. Hãy thử lại hoặc dùng Tạo thủ công!', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAIFillSingle = async () => {
    if (!hanzi.trim() && !meaning.trim()) {
      return showToast('Nhập Chữ Hán hoặc Nghĩa tiếng Việt trước', 'error');
    }
    setLoading(true);
    try {
      const payload = {
        contents: [
          {
            parts: [
              {
                text: `Điền thông tin flashcard tiếng Trung cho: "${hanzi || meaning}". Trả về JSON object gồm: hanzi, pinyin, meaning, exampleHanzi, exampleMeaning.`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              hanzi: { type: 'STRING' },
              pinyin: { type: 'STRING' },
              meaning: { type: 'STRING' },
              exampleHanzi: { type: 'STRING' },
              exampleMeaning: { type: 'STRING' },
            },
          },
        },
      };
      const res = await callGeminiFlash(payload);
      const raw = res?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (raw) {
        const obj = JSON.parse(raw);
        if (obj.hanzi) setHanzi(obj.hanzi);
        if (obj.pinyin) setPinyin(obj.pinyin);
        if (obj.meaning) setMeaning(obj.meaning);
        if (obj.exampleHanzi) setExampleHanzi(obj.exampleHanzi);
        if (obj.exampleMeaning) setExampleMeaning(obj.exampleMeaning);
        showToast('AI đã điền phần còn thiếu!', 'success');
      }
    } catch {
      showToast('AI tạm bận, hãy nhập thủ công nhé.', 'info');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
      <div className="grid grid-cols-2 gap-2 bg-white p-1 rounded-2xl border border-[#EBE4D8]">
        <button
          onClick={() => setMode('ai')}
          className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
            mode === 'ai' ? 'bg-[#1B5E3F] text-white' : 'text-[#5E6B73]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" /> Tạo bằng AI
        </button>
        <button
          onClick={() => setMode('manual')}
          className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
            mode === 'manual' ? 'bg-[#1B5E3F] text-white' : 'text-[#5E6B73]'
          }`}
        >
          <Edit3 className="w-3.5 h-3.5" /> Tạo thủ công
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3 space-y-1.5">
        <label className="text-[11px] font-bold text-[#5E6B73]">Lưu vào bộ thẻ:</label>
        <select
          value={destId}
          onChange={(e) => setTargetDeckId(e.target.value)}
          className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs font-bold"
        >
          {decks.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {mode === 'ai' ? (
        <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-3">
          <div>
            <label className="text-xs font-bold text-[#1F2933]">Chủ đề giao tiếp</label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="VD: Mua sắm trả giá, Hỏi đường tàu điện ngầm, Phỏng vấn xin việc..."
              className="mt-1.5 w-full rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] p-3 text-xs focus:outline-none focus:border-[#1B5E3F]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-bold text-[#5E6B73]">Trình độ</label>
              <select
                value={hsk}
                onChange={(e) => setHsk(e.target.value)}
                className="mt-1 w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-2.5 py-2 text-xs font-bold"
              >
                {['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-[#5E6B73]">Số lượng ({count} thẻ)</label>
              <input
                type="range"
                min={5}
                max={15}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="mt-2.5 w-full accent-[#1B5E3F]"
              />
            </div>
          </div>
          <button
            onClick={handleGenerateAI}
            disabled={loading}
            className="w-full py-3 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {loading ? 'AI đang soạn bộ thẻ...' : `Tạo ngay ${count} thẻ bằng AI`}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1F2933]">Thêm từng thẻ</span>
              <button
                onClick={handleAIFillSingle}
                disabled={loading}
                className="px-2.5 py-1 rounded-xl bg-[#E8F3ED] text-[#1B5E3F] text-[11px] font-bold flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" /> AI điền thiếu
              </button>
            </div>
            <input
              value={hanzi}
              onChange={(e) => setHanzi(e.target.value)}
              placeholder="Chữ Hán (VD: 咖啡)"
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
            />
            <input
              value={pinyin}
              onChange={(e) => setPinyin(e.target.value)}
              placeholder="Pinyin (VD: kāfēi)"
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
            />
            <input
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              placeholder="Nghĩa tiếng Việt (VD: Cà phê)"
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
            />
            <input
              value={exampleHanzi}
              onChange={(e) => setExampleHanzi(e.target.value)}
              placeholder="Câu ví dụ tiếng Trung (tùy chọn)"
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
            />
            <input
              value={exampleMeaning}
              onChange={(e) => setExampleMeaning(e.target.value)}
              placeholder="Dịch câu ví dụ (tùy chọn)"
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
            />
            <button
              onClick={() => {
                if (!hanzi.trim() || !meaning.trim()) {
                  return showToast('Nhập ít nhất Chữ Hán và Nghĩa tiếng Việt', 'error');
                }
                const c = createCard(
                  {
                    hanzi: hanzi.trim(),
                    pinyin: pinyin.trim() || '...',
                    meaning: meaning.trim(),
                    radical: 'Tự tạo',
                    breakdown: 'Thẻ học tự tạo.',
                    exampleHanzi: exampleHanzi.trim() || hanzi.trim(),
                    examplePinyin: pinyin.trim() || '',
                    exampleMeaning: exampleMeaning.trim() || meaning.trim(),
                    grammar: 'Ghi chú cá nhân.',
                    keyWords: [],
                    topic: destDeck?.topic || 'Chung',
                    hskLevel: hsk,
                    emoji: '📝',
                  },
                  makeId('man')
                );
                onAddCards(destId, [c]);
                setHanzi('');
                setPinyin('');
                setMeaning('');
                setExampleHanzi('');
                setExampleMeaning('');
              }}
              className="w-full py-2.5 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold"
            >
              Thêm thẻ vào bộ
            </button>
          </div>

          <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#1F2933]">Nhập nhanh nhiều dòng</div>
            <textarea
              rows={3}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'咖啡 | kāfēi | Cà phê\n茶 | chá | Trà'}
              className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] p-2.5 text-xs"
            />
            <button
              onClick={() => {
                const lines = bulkText
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean);
                if (lines.length === 0) return showToast('Nhập ít nhất 1 dòng', 'error');
                const cards = lines.map((line) => {
                  const [hz = '', py = '', mn = ''] = line.split('|').map((s) => s.trim());
                  return createCard(
                    {
                      hanzi: hz || line,
                      pinyin: py || '...',
                      meaning: mn || 'Chưa có nghĩa',
                      radical: 'Nhập nhanh',
                      breakdown: 'Thẻ nhập nhanh.',
                      exampleHanzi: hz || line,
                      examplePinyin: py || '',
                      exampleMeaning: mn || '',
                      grammar: 'Từ vựng tự thêm.',
                      keyWords: [],
                      topic: destDeck?.topic || 'Chung',
                      hskLevel: hsk,
                      emoji: '✨',
                    },
                    makeId('bulk')
                  );
                });
                onAddCards(destId, cards);
                setBulkText('');
              }}
              className="w-full py-2.5 rounded-2xl bg-[#C84B31] text-white text-xs font-bold"
            >
              Nhập danh sách thẻ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 13. REVIEW & STATS TAB (SHOWS ALL SYNCED PROGRESS + 6-MODE QUIZ)
// ============================================================================
function ReviewView({
  data,
  reviewCards,
  favoriteCards,
  onStartReview,
  onStartQuiz,
}: {
  data: UserLearningPayload;
  reviewCards: Flashcard[];
  favoriteCards: Flashcard[];
  onStartReview: () => void;
  onStartQuiz: (deckId: string, mode: number) => void;
}) {
  const allCards = useMemo(() => data.decks.flatMap((d) => d.cards), [data.decks]);
  const masteredCount = allCards.filter((c) => c.status === 'mastered').length;
  const totalAnswers = data.answer_logs.length;
  const correctAnswers = data.answer_logs.filter((a) => a.isCorrect).length;
  const accuracy = totalAnswers > 0 ? Math.round((correctAnswers / totalAnswers) * 100) : 100;

  const [quizDeckId, setQuizDeckId] = useState(data.decks[0]?.id || '');

  const last7Days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const key = getDateKeyOffset(6 - i);
      return { key, label: key.slice(5), val: data.study_time.dailyCounts[key] || 0 };
    });
  }, [data.study_time.dailyCounts]);

  const maxBar = Math.max(5, ...last7Days.map((d) => d.val));

  const quizModes = [
    { id: 1, title: '1. Hán → Nghĩa', desc: 'Nhìn chữ Hán chọn nghĩa' },
    { id: 2, title: '2. Nghĩa → Hán', desc: 'Nhìn nghĩa chọn chữ Hán' },
    { id: 3, title: '3. Nghe → Chọn Hán', desc: 'Nghe phát âm chọn chữ' },
    { id: 4, title: '4. Nghe câu → Nghĩa', desc: 'Nghe câu ví dụ chọn nghĩa' },
    { id: 5, title: '5. Điền từ vào câu', desc: 'Hoàn thành câu còn thiếu' },
    { id: 6, title: '6. Sắp xếp câu', desc: 'Ghép thành câu hoàn chỉnh' },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
      {/* Level & Study Time Banner */}
      <div className="bg-gradient-to-r from-[#1B5E3F] to-[#267A52] text-white rounded-3xl p-4 flex items-center justify-between shadow-sm">
        <div>
          <div className="text-[11px] opacity-85 font-semibold flex items-center gap-1">
            <Award className="w-3.5 h-3.5" /> Cấp độ {data.learning_level.level} · Mục tiêu{' '}
            {data.learning_level.hskTarget}
          </div>
          <div className="text-xl font-bold mt-0.5">{data.learning_level.xp} XP</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] opacity-85 flex items-center justify-end gap-1">
            <Clock className="w-3.5 h-3.5" /> Thời gian học
          </div>
          <div className="text-sm font-bold mt-0.5">
            {formatStudyTime(data.study_time.totalStudySeconds)}
          </div>
        </div>
      </div>

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3">
          <div className="text-[11px] text-[#5E6B73]">Cần ôn hôm nay</div>
          <div className="text-2xl font-bold text-[#C84B31] mt-0.5">{reviewCards.length}</div>
        </div>
        <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3">
          <div className="text-[11px] text-[#5E6B73]">Đã nắm vững</div>
          <div className="text-2xl font-bold text-[#1B5E3F] mt-0.5">
            {masteredCount}/{allCards.length}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3">
          <div className="text-[11px] text-[#5E6B73]">Từ yêu thích ⭐</div>
          <div className="text-xl font-bold text-amber-500 mt-0.5">{favoriteCards.length}</div>
        </div>
        <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3">
          <div className="text-[11px] text-[#5E6B73]">Tỷ lệ trả lời đúng</div>
          <div className="text-xl font-bold text-[#1B5E3F] mt-0.5">{accuracy}%</div>
        </div>
      </div>

      <button
        onClick={onStartReview}
        disabled={reviewCards.length === 0}
        className="w-full py-3.5 rounded-2xl bg-[#C84B31] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
      >
        <RefreshCw className="w-4 h-4" />
        {reviewCards.length > 0
          ? `Ôn ngay ${reviewCards.length} thẻ cần ôn`
          : 'Không có thẻ cần ôn tập'}
      </button>

      {/* 7-Day Chart */}
      <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4">
        <div className="text-xs font-bold text-[#1F2933] mb-3">Thống kê 7 ngày gần nhất</div>
        <div className="flex items-end justify-between gap-2 h-24">
          {last7Days.map((d) => (
            <div key={d.key} className="flex-1 flex flex-col items-center gap-1">
              <span className="text-[10px] font-bold text-[#1B5E3F]">{d.val}</span>
              <div className="w-full bg-[#FAF7F2] rounded-lg h-14 flex items-end overflow-hidden">
                <div
                  className="w-full bg-[#1B5E3F] rounded-t-lg transition-all"
                  style={{ height: `${Math.max(8, Math.round((d.val / maxBar) * 100))}%` }}
                />
              </div>
              <span className="text-[9px] text-[#5E6B73]">{d.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Topic Progress */}
      <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-2.5">
        <div className="text-xs font-bold text-[#1F2933]">Tiến độ từng chủ đề</div>
        {Object.values(data.topic_progress).map((tp) => (
          <div key={tp.topic} className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="font-semibold text-[#1F2933]">{tp.topic}</span>
              <span className="font-bold text-[#1B5E3F]">
                {tp.masteredCards}/{tp.totalCards} ({tp.percent}%)
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#FAF7F2] rounded-full overflow-hidden">
              <div className="h-full bg-[#1B5E3F]" style={{ width: `${tp.percent}%` }} />
            </div>
          </div>
        ))}
      </div>

      {/* 6-Mode Quiz Launcher */}
      <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#1F2933]">Trắc nghiệm 6 dạng</span>
          <select
            value={quizDeckId}
            onChange={(e) => setQuizDeckId(e.target.value)}
            className="rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-2 py-1 text-[11px] font-bold max-w-[160px]"
          >
            {data.decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {quizModes.map((qm) => (
            <button
              key={qm.id}
              onClick={() => onStartQuiz(quizDeckId || data.decks[0]?.id, qm.id)}
              className="p-2.5 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] text-left hover:border-[#1B5E3F] active:scale-95"
            >
              <div className="text-xs font-bold text-[#1B5E3F]">{qm.title}</div>
              <div className="text-[10px] text-[#5E6B73] mt-0.5">{qm.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Recent Quiz Results */}
      {data.quiz_results.length > 0 && (
        <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 space-y-2">
          <div className="text-xs font-bold text-[#1F2933]">Kết quả kiểm tra gần nhất</div>
          {data.quiz_results
            .slice(-4)
            .reverse()
            .map((qr) => (
              <div
                key={qr.id}
                className="flex items-center justify-between text-xs p-2 rounded-xl bg-[#FAF7F2]"
              >
                <span className="font-semibold truncate">{qr.deckName}</span>
                <span className="font-bold text-[#1B5E3F] shrink-0">
                  {qr.score}/{qr.total} ({qr.accuracy}%)
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 14. QUIZ ENGINE VIEW (6 MODES)
// ============================================================================
function QuizView({
  deck,
  mode,
  uiSounds,
  onAnswerLog,
  onComplete,
  onClose,
}: {
  deck: Deck;
  mode: number;
  uiSounds: boolean;
  onAnswerLog: (card: Flashcard, isCorrect: boolean) => void;
  onComplete: (score: number, total: number) => void;
  onClose: () => void;
}) {
  const questions = useMemo(() => shuffleList(deck.cards), [deck.cards]);
  const [qIdx, setQIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [arranged, setArranged] = useState<string[]>([]);
  const [finished, setFinished] = useState(false);

  const current = questions[qIdx];

  const options = useMemo(() => {
    if (!current) return [];
    const others = shuffleList(deck.cards.filter((c) => c.id !== current.id)).slice(0, 3);
    return shuffleList([current, ...others]);
  }, [current, deck.cards]);

  const sentenceChunks = useMemo(() => {
    if (!current) return [];
    const clean = current.exampleHanzi.replace(/[，。！？、]/g, '');
    const chars = Array.from(clean);
    const chunks: string[] = [];
    for (let i = 0; i < chars.length; i += 2) {
      chunks.push(chars.slice(i, i + 2).join(''));
    }
    return shuffleList(chunks);
  }, [current]);

  useEffect(() => {
    setSelected(null);
    setArranged([]);
    if (current && (mode === 3 || mode === 4)) {
      speakChinese(mode === 3 ? current.hanzi : current.exampleHanzi, { rate: 0.9 });
    }
  }, [qIdx, current, mode]);

  if (!current || finished) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="text-5xl">🏆</div>
        <h3 className="text-xl font-bold text-[#1F2933]">Hoàn thành trắc nghiệm!</h3>
        <div className="text-3xl font-bold text-[#1B5E3F]">
          {score} / {questions.length}
        </div>
        <p className="text-xs text-[#5E6B73]">Điểm số và lịch sử câu trả lời đã được lưu tự động.</p>
        <button
          onClick={onClose}
          className="px-6 py-3 rounded-2xl bg-[#1B5E3F] text-white text-sm font-bold"
        >
          Quay lại
        </button>
      </div>
    );
  }

  const handleAnswer = (isCorrect: boolean, chosenKey: string) => {
    if (selected !== null) return;
    setSelected(chosenKey);
    onAnswerLog(current, isCorrect);
    if (isCorrect) {
      setScore((s) => s + 1);
      playUiSound('correct', uiSounds);
    } else {
      playUiSound('wrong', uiSounds);
    }
  };

  const handleNext = () => {
    if (qIdx + 1 >= questions.length) {
      setFinished(true);
      onComplete(score, questions.length);
    } else {
      setQIdx((i) => i + 1);
    }
  };

  const targetSentence = current.exampleHanzi.replace(/[，。！？、]/g, '');

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
      <div className="flex items-center justify-between">
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-xl bg-white border border-[#EBE4D8] text-xs font-bold flex items-center gap-1"
        >
          <ChevronLeft className="w-4 h-4" /> Thoát
        </button>
        <span className="text-xs font-bold text-[#1B5E3F]">
          Câu {qIdx + 1}/{questions.length} · Điểm: {score}
        </span>
      </div>

      <div className="bg-white rounded-3xl border border-[#EBE4D8] p-5 text-center space-y-3">
        {mode === 1 && <div className="text-4xl font-bold text-[#1F2933]">{current.hanzi}</div>}
        {mode === 2 && <div className="text-xl font-bold text-[#1B5E3F]">{current.meaning}</div>}
        {(mode === 3 || mode === 4) && (
          <button
            onClick={() =>
              speakChinese(mode === 3 ? current.hanzi : current.exampleHanzi, { rate: 0.9 })
            }
            className="mx-auto px-5 py-3 rounded-2xl bg-[#E8F3ED] text-[#1B5E3F] text-sm font-bold flex items-center gap-2"
          >
            <Volume2 className="w-5 h-5" /> Nghe lại phát âm
          </button>
        )}
        {mode === 5 && (
          <div className="space-y-1">
            <div className="text-lg font-bold text-[#1F2933]">
              {current.exampleHanzi.replace(current.hanzi, ' ______ ')}
            </div>
            <div className="text-xs text-[#5E6B73]">{current.exampleMeaning}</div>
          </div>
        )}
        {mode === 6 && (
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#5E6B73]">Sắp xếp thành câu có nghĩa:</div>
            <div className="text-sm font-bold text-[#1B5E3F]">{current.exampleMeaning}</div>
            <div className="min-h-[44px] p-2 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] flex flex-wrap gap-1.5 justify-center">
              {arranged.map((ch, idx) => (
                <button
                  key={idx}
                  onClick={() =>
                    selected === null && setArranged((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="px-2.5 py-1 rounded-xl bg-[#1B5E3F] text-white text-sm font-bold"
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {mode === 6 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 justify-center">
            {sentenceChunks.map((ch, idx) => (
              <button
                key={idx}
                disabled={selected !== null}
                onClick={() => setArranged((prev) => [...prev, ch])}
                className="px-3 py-2 rounded-xl bg-white border border-[#EBE4D8] text-sm font-bold text-[#1F2933]"
              >
                {ch}
              </button>
            ))}
          </div>
          {selected === null && (
            <button
              onClick={() => {
                const joined = arranged.join('');
                handleAnswer(joined === targetSentence, joined);
              }}
              className="w-full py-3 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold"
            >
              Kiểm tra đáp án
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2">
          {options.map((opt) => {
            const label =
              mode === 1
                ? opt.meaning
                : mode === 2 || mode === 3 || mode === 5
                ? opt.hanzi
                : opt.exampleMeaning;
            const isRight = opt.id === current.id;
            const isChosen = selected === opt.id;
            let cls = 'bg-white border-[#EBE4D8] text-[#1F2933]';
            if (selected !== null) {
              if (isRight) cls = 'bg-[#E8F3ED] border-[#1B5E3F] text-[#1B5E3F]';
              else if (isChosen) cls = 'bg-[#FBECE8] border-[#C84B31] text-[#C84B31]';
            }
            return (
              <button
                key={opt.id}
                onClick={() => handleAnswer(isRight, opt.id)}
                className={`p-3.5 rounded-2xl border-2 text-sm font-bold text-left transition-all ${cls}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {selected !== null && (
        <div className="bg-white rounded-2xl border border-[#EBE4D8] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-bold text-sm text-[#1F2933]">{current.hanzi}</span>{' '}
              <span className="text-xs font-semibold text-[#C84B31]">({current.pinyin})</span>
            </div>
            <button
              onClick={() => speakChinese(current.hanzi, { rate: 0.9 })}
              className="p-1.5 rounded-xl bg-[#E8F3ED] text-[#1B5E3F]"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
          <div className="text-xs text-[#5E6B73]">{current.meaning}</div>
          <button
            onClick={handleNext}
            className="w-full py-2.5 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold"
          >
            {qIdx + 1 >= questions.length ? 'Xem kết quả' : 'Câu tiếp theo'}
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 15. DECKS MANAGEMENT TAB
// ============================================================================
function DecksView({
  data,
  onUpdateDecks,
  showToast,
  onStudyDeck,
  onQuizDeck,
}: {
  data: UserLearningPayload;
  onUpdateDecks: (updater: (prev: Deck[]) => Deck[]) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onStudyDeck: (deckId: string) => void;
  onQuizDeck: (deckId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [filterFav, setFilterFav] = useState(false);
  const [showNewDeck, setShowNewDeck] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHsk, setNewHsk] = useState('HSK 1');
  const [editingDeckId, setEditingDeckId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const completedIds = useMemo(
    () => new Set(data.completed_lessons.map((l) => l.deckId)),
    [data.completed_lessons]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.decks.filter((d) => {
      const matchQ = d.name.toLowerCase().includes(q) || d.hskLevel.toLowerCase().includes(q);
      const matchFav = !filterFav || d.cards.some((c) => c.isFavorite);
      return matchQ && matchFav;
    });
  }, [data.decks, query, filterFav]);

  const editingDeck = data.decks.find((d) => d.id === editingDeckId) || null;

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1 relative">
          <Search className="w-3.5 h-3.5 text-[#5E6B73] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm bộ thẻ..."
            className="w-full rounded-xl bg-white border border-[#EBE4D8] pl-8 pr-3 py-2 text-xs"
          />
        </div>
        <button
          onClick={() => setFilterFav((v) => !v)}
          className={`p-2 rounded-xl border ${
            filterFav
              ? 'bg-amber-50 border-amber-300 text-amber-500'
              : 'bg-white border-[#EBE4D8] text-[#5E6B73]'
          }`}
          title="Lọc bộ có từ yêu thích"
        >
          <Star className={`w-4 h-4 ${filterFav ? 'fill-amber-400' : ''}`} />
        </button>
        <button
          onClick={() => setShowNewDeck((v) => !v)}
          className="p-2 rounded-xl bg-[#1B5E3F] text-white shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {showNewDeck && (
        <div className="bg-white rounded-2xl border border-[#1B5E3F] p-3 space-y-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên bộ thẻ mới (VD: Giao tiếp Du lịch)"
            className="w-full rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-3 py-2 text-xs"
          />
          <div className="flex gap-2">
            <select
              value={newHsk}
              onChange={(e) => setNewHsk(e.target.value)}
              className="rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] px-2.5 py-2 text-xs font-bold"
            >
              {['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'].map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                if (!newName.trim()) return showToast('Vui lòng nhập tên bộ thẻ', 'error');
                const deck: Deck = {
                  id: makeId('deck'),
                  name: newName.trim(),
                  description: 'Bộ thẻ tự tạo',
                  topic: newName.trim(),
                  hskLevel: newHsk,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                  cards: [],
                };
                onUpdateDecks((prev) => [deck, ...prev]);
                setNewName('');
                setShowNewDeck(false);
                showToast('Đã tạo bộ thẻ mới!', 'success');
              }}
              className="flex-1 py-2 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold"
            >
              Tạo bộ thẻ
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {filtered.map((deck) => {
          const revCount = deck.cards.filter((c) => c.status === 'review').length;
          const mastered = deck.cards.filter((c) => c.status === 'mastered').length;
          const pct = deck.cards.length > 0 ? Math.round((mastered / deck.cards.length) * 100) : 0;
          const isCompleted = completedIds.has(deck.id);
          const inProg = data.in_progress_lessons[deck.id];

          return (
            <div
              key={deck.id}
              className="bg-white rounded-3xl border border-[#EBE4D8] p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-sm text-[#1F2933] truncate">{deck.name}</span>
                    {isCompleted ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#E8F3ED] text-[#1B5E3F] text-[10px] font-bold">
                        Đã hoàn thành
                      </span>
                    ) : inProg && inProg.cardIndex > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">
                        Đang học dở ({inProg.cardIndex + 1}/{deck.cards.length})
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-[#5E6B73] mt-0.5">
                    {deck.hskLevel} · {deck.cards.length} thẻ ·{' '}
                    <span className="text-[#C84B31] font-semibold">{revCount} cần ôn</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingDeckId(deck.id)}
                    className="p-1.5 rounded-xl bg-[#FAF7F2] text-[#1F2933]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      const copy: Deck = {
                        ...deck,
                        id: makeId('deck'),
                        name: `${deck.name} (Bản sao)`,
                        createdAt: Date.now(),
                        updatedAt: Date.now(),
                        cards: deck.cards.map((c) => ({ ...c, id: makeId('card') })),
                      };
                      onUpdateDecks((prev) => [copy, ...prev]);
                      showToast('Đã sao chép bộ thẻ', 'success');
                    }}
                    className="p-1.5 rounded-xl bg-[#FAF7F2] text-[#1F2933]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setConfirmDeleteId(deck.id)}
                    className="p-1.5 rounded-xl bg-[#FBECE8] text-[#C84B31]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="h-1.5 w-full bg-[#FAF7F2] rounded-full overflow-hidden">
                <div className="h-full bg-[#1B5E3F]" style={{ width: `${pct}%` }} />
              </div>

              {confirmDeleteId === deck.id ? (
                <div className="flex items-center justify-between bg-[#FBECE8] p-2 rounded-xl text-xs">
                  <span className="font-bold text-[#C84B31]">Xác nhận xóa bộ thẻ?</span>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-1 rounded-lg bg-white text-[#1F2933] font-bold"
                    >
                      Hủy
                    </button>
                    <button
                      onClick={() => {
                        if (data.decks.length <= 1) {
                          return showToast('Cần giữ lại ít nhất 1 bộ thẻ', 'error');
                        }
                        onUpdateDecks((prev) => prev.filter((d) => d.id !== deck.id));
                        setConfirmDeleteId(null);
                        showToast('Đã xóa bộ thẻ', 'info');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#C84B31] text-white font-bold"
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => onStudyDeck(deck.id)}
                    className="py-2 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold"
                  >
                    {inProg && inProg.cardIndex > 0 ? 'Học tiếp' : 'Học ngay'}
                  </button>
                  <button
                    onClick={() => onQuizDeck(deck.id)}
                    className="py-2 rounded-xl bg-[#E8F3ED] text-[#1B5E3F] text-xs font-bold"
                  >
                    Trắc nghiệm
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {editingDeck && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
          onClick={() => setEditingDeckId(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-3xl p-4 max-h-[82dvh] flex flex-col space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-2.5">
              <div className="font-bold text-sm text-[#1F2933] truncate">
                Thẻ trong "{editingDeck.name}" ({editingDeck.cards.length})
              </div>
              <button onClick={() => setEditingDeckId(null)} className="p-1.5 rounded-full bg-[#FAF7F2]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {editingDeck.cards.map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#1F2933]">
                      {c.hanzi} <span className="text-xs text-[#C84B31]">{c.pinyin}</span>
                    </div>
                    <div className="text-xs text-[#5E6B73] truncate">{c.meaning}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => speakChinese(c.hanzi, { rate: 0.9 })}
                      className="p-1.5 rounded-lg bg-white text-[#1B5E3F]"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() =>
                        onUpdateDecks((prev) =>
                          prev.map((d) =>
                            d.id === editingDeck.id
                              ? { ...d, cards: d.cards.filter((x) => x.id !== c.id), updatedAt: Date.now() }
                              : d
                          )
                        )
                      }
                      className="p-1.5 rounded-lg bg-[#FBECE8] text-[#C84B31]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 16. QUIZLET-INSPIRED ACCOUNT & SUPABASE SYNC MODAL
// ============================================================================
function AccountModal({
  session,
  sbConfig,
  onSaveConfig,
  client,
  data,
  syncStatus,
  offlineQueueCount,
  isOnline,
  guestInfo,
  onAuthSuccess,
  onSignOut,
  onManualSync,
  onMigrateGuest,
  onClearGuestLocal,
  onUpdateProfile,
  onExportJson,
  onImportJson,
  showToast,
  onClose,
}: {
  session: SupabaseSession | null;
  sbConfig: SupabaseConfig;
  onSaveConfig: (cfg: SupabaseConfig) => void;
  client: SupabaseCloudClient;
  data: UserLearningPayload;
  syncStatus: SyncStatus;
  offlineQueueCount: number;
  isOnline: boolean;
  guestInfo: ReturnType<typeof detectLocalGuestData>;
  onAuthSuccess: (sess: SupabaseSession) => void;
  onSignOut: () => void;
  onManualSync: () => void;
  onMigrateGuest: () => Promise<boolean>;
  onClearGuestLocal: () => void;
  onUpdateProfile: (fullName: string, hskTarget: string) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onClose: () => void;
}) {
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'forgot'>('login');
  const [manageTab, setManageTab] = useState<'profile' | 'security' | 'sync' | 'config'>('sync');
  const [showConfigPanel, setShowConfigPanel] = useState(false);

  // Auth form
  const [fullName, setFullName] = useState(session?.user?.user_metadata?.full_name || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(
    null
  );
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');

  // Change password & profile
  const [newPassword, setNewPassword] = useState('');
  const [profileName, setProfileName] = useState(session?.user?.user_metadata?.full_name || '');
  const [profileHsk, setProfileHsk] = useState(data.learning_level.hskTarget || 'HSK 2');

  // Supabase config inputs
  const [cfgUrl, setCfgUrl] = useState(sbConfig.url);
  const [cfgKey, setCfgKey] = useState(sbConfig.anonKey);
  const [cfgTestMsg, setCfgTestMsg] = useState('');
  const [migratedOk, setMigratedOk] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  const handleSaveSupabaseConfig = async () => {
    setCfgTestMsg('');
    if (!cfgUrl.trim().startsWith('https://')) {
      setCfgTestMsg('URL phải bắt đầu bằng https:// (VD: https://xxxx.supabase.co)');
      return;
    }
    if (isServiceRoleKey(cfgKey)) {
      setCfgTestMsg(
        'CẢNH BÁO BẢO MẬT: Tuyệt đối KHÔNG dùng service_role key ở frontend! Hãy chỉ dùng anon / publishable key.'
      );
      return;
    }
    const nextCfg = { url: cfgUrl.trim().replace(/\/+$/, ''), anonKey: cfgKey.trim() };
    const testClient = new SupabaseCloudClient(nextCfg);
    setLoading(true);
    const res = await testClient.testConnection();
    setLoading(false);
    setCfgTestMsg(res.message);
    if (res.ok) {
      onSaveConfig(nextCfg);
      showToast('Đã lưu và kết nối máy chủ Supabase!', 'success');
      setShowConfigPanel(false);
    }
  };

  const handleLogin = async () => {
    setNotice(null);
    if (!client.isConfigured()) {
      setShowConfigPanel(true);
      setNotice({
        type: 'info',
        text: 'Vui lòng dán Supabase Project URL và Anon/Publishable Key để kết nối máy chủ.',
      });
      return;
    }
    if (!email.trim() || !password) {
      return setNotice({ type: 'error', text: 'Vui lòng nhập đầy đủ Email và Mật khẩu.' });
    }
    setLoading(true);
    try {
      const sess = await client.signInWithPassword(email.trim(), password);
      onAuthSuccess(sess);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Đăng nhập thất bại.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setNotice(null);
    if (!client.isConfigured()) {
      setShowConfigPanel(true);
      return;
    }
    if (!fullName.trim() || !email.trim() || password.length < 6) {
      return setNotice({
        type: 'error',
        text: 'Vui lòng nhập Họ tên, Email hợp lệ và Mật khẩu từ 6 ký tự trở lên.',
      });
    }
    if (password !== confirmPassword) {
      return setNotice({ type: 'error', text: 'Mật khẩu xác nhận không khớp.' });
    }
    setLoading(true);
    try {
      const res = await client.signUp(email.trim(), password, fullName.trim());
      if (res?.access_token && res?.user) {
        onAuthSuccess(res as SupabaseSession);
      } else {
        setPendingVerifyEmail(email.trim());
        setNotice({
          type: 'success',
          text: 'Đăng ký thành công! Vui lòng mở hộp thư Email để xác thực tài khoản trước khi đăng nhập.',
        });
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Đăng ký thất bại.' });
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async () => {
    setNotice(null);
    if (!client.isConfigured()) return setShowConfigPanel(true);
    if (!email.trim()) return setNotice({ type: 'error', text: 'Vui lòng nhập Email của bạn.' });
    setLoading(true);
    try {
      await client.recoverPassword(email.trim());
      setNotice({
        type: 'success',
        text: 'Đã gửi liên kết đặt lại mật khẩu! Vui lòng kiểm tra hộp thư Email.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Không thể gửi email khôi phục.' });
    } finally {
      setLoading(false);
    }
  };

  const twelveGroups = [
    { label: '1. Lịch sử học tập', val: `${data.study_history.length} phiên` },
    { label: '2. Bài đã hoàn thành', val: `${data.completed_lessons.length} bài` },
    { label: '3. Bài đang học dở', val: `${Object.keys(data.in_progress_lessons).length} bài` },
    { label: '4. Điểm & KQ kiểm tra', val: `${data.quiz_results.length} bài` },
    { label: '5. Từ vựng đã lưu', val: `${data.decks.reduce((a, d) => a + d.cards.length, 0)} thẻ` },
    { label: '6. Từ vựng yêu thích', val: `${data.favorite_cards.length} từ` },
    { label: '7. Câu đúng / sai', val: `${data.answer_logs.length} lượt` },
    { label: '8. Lịch sử bài tập', val: `${data.exercise_history.length} lượt` },
    { label: '9. Tiến độ chủ đề', val: `${Object.keys(data.topic_progress).length} chủ đề` },
    { label: '10. Cấp độ học tập', val: `Lv.${data.learning_level.level} (${data.learning_level.hskTarget})` },
    { label: '11. Thời gian & chuỗi', val: `${formatStudyTime(data.study_time.totalStudySeconds)}` },
    { label: '12. Thiết lập cá nhân', val: 'Đã đồng bộ' },
  ];

  const renderSupabaseConfigBox = () => (
    <div className="space-y-3 bg-[#FAF7F2] p-3.5 rounded-2xl border border-[#EBE4D8]">
      <div className="flex items-center gap-2 text-xs font-bold text-[#1B5E3F]">
        <Database className="w-4 h-4" /> Kết nối máy chủ Supabase (An toàn với RLS)
      </div>
      <p className="text-[11px] text-[#5E6B73] leading-relaxed">
        Nhập <b>Project URL</b> và <b>Anon / Publishable Key</b> từ Supabase Dashboard. Hệ thống tự động chặn <code>service_role</code> key để đảm bảo bảo mật.
      </p>
      <input
        value={cfgUrl}
        onChange={(e) => setCfgUrl(e.target.value)}
        placeholder="https://your-project-id.supabase.co"
        className="w-full rounded-xl bg-white border border-[#EBE4D8] px-3 py-2 text-xs"
      />
      <input
        value={cfgKey}
        onChange={(e) => setCfgKey(e.target.value)}
        placeholder="eyJhbGciOi... (Publishable / Anon Key)"
        className="w-full rounded-xl bg-white border border-[#EBE4D8] px-3 py-2 text-xs font-mono"
      />
      {cfgTestMsg && (
        <div
          className={`p-2.5 rounded-xl text-[11px] font-semibold ${
            cfgTestMsg.includes('thành công')
              ? 'bg-[#E8F3ED] text-[#1B5E3F]'
              : 'bg-[#FBECE8] text-[#C84B31]'
          }`}
        >
          {cfgTestMsg}
        </div>
      )}
      <div className="flex gap-2">
        <button
          onClick={handleSaveSupabaseConfig}
          disabled={loading}
          className="flex-1 py-2.5 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold flex items-center justify-center gap-1.5"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          Kiểm tra & Lưu kết nối
        </button>
        <button
          onClick={() => {
            try {
              navigator.clipboard?.writeText(SUPABASE_SQL_SCHEMA);
              showToast('Đã sao chép mã SQL + RLS!', 'success');
            } catch {
              showToast('Không thể sao chép tự động', 'error');
            }
          }}
          className="px-3 py-2.5 rounded-xl bg-white border border-[#EBE4D8] text-[11px] font-bold text-[#1F2933] flex items-center gap-1"
        >
          <Copy className="w-3.5 h-3.5" /> SQL + RLS
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 max-h-[90dvh] overflow-y-auto space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Close Row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#1B5E3F]" />
            <span className="font-bold text-sm text-[#1F2933]">
              {session ? 'Quản lý Tài khoản & Đồng bộ' : 'Tài khoản HánNgữ Card'}
            </span>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full bg-[#F4F6FA] text-[#5E6B73]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!session ? (
          /* ================= QUIZLET-INSPIRED AUTH UI ================= */
          <div className="space-y-4">
            {/* Tabs with wavy underline */}
            <div className="flex items-center gap-6 px-1">
              <button
                onClick={() => {
                  setAuthTab('signup');
                  setNotice(null);
                }}
                className={`relative pb-2 text-lg font-extrabold transition-colors ${
                  authTab === 'signup' ? 'text-[#1F2933]' : 'text-[#64748B]'
                }`}
              >
                Đăng ký
                {authTab === 'signup' && (
                  <svg className="absolute left-0 -bottom-0.5 w-full h-2" viewBox="0 0 80 8" fill="none">
                    <path
                      d="M2 5 C12 1, 20 8, 30 4 C40 0, 50 8, 60 4 C70 0, 76 6, 78 4"
                      stroke="#1B5E3F"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              </button>
              <button
                onClick={() => {
                  setAuthTab('login');
                  setNotice(null);
                }}
                className={`relative pb-2 text-lg font-extrabold transition-colors ${
                  authTab === 'login' ? 'text-[#1F2933]' : 'text-[#64748B]'
                }`}
              >
                Đăng nhập
                {authTab === 'login' && (
                  <svg className="absolute left-0 -bottom-0.5 w-full h-2" viewBox="0 0 96 8" fill="none">
                    <path
                      d="M2 5 C14 1, 24 8, 36 4 C48 0, 60 8, 72 4 C84 0, 90 6, 94 4"
                      stroke="#C84B31"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              </button>
            </div>

            {/* Supabase Connection Pill */}
            <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] text-[11px]">
              <span className="flex items-center gap-1.5 font-semibold text-[#1F2933]">
                {client.isConfigured() ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#1B5E3F]" /> Đã kết nối máy chủ Supabase
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Chưa kết nối máy chủ Supabase
                  </>
                )}
              </span>
              <button
                onClick={() => setShowConfigPanel((v) => !v)}
                className="font-bold text-[#1B5E3F] underline"
              >
                {showConfigPanel ? 'Ẩn cấu hình' : 'Cấu hình'}
              </button>
            </div>

            {showConfigPanel && renderSupabaseConfigBox()}

            {authTab !== 'forgot' && (
              <>
                {/* Google OAuth Pill Button */}
                <button
                  onClick={() => {
                    if (!client.isConfigured()) {
                      setShowConfigPanel(true);
                      setNotice({
                        type: 'info',
                        text: 'Hãy nhập Supabase URL & Anon Key trước khi đăng nhập Google.',
                      });
                      return;
                    }
                    window.location.href = client.getGoogleOAuthUrl();
                  }}
                  className="w-full py-3 rounded-full bg-[#F4F6FA] hover:bg-[#EAEFF7] text-[#1F2933] text-sm font-bold flex items-center justify-center gap-2.5 transition-colors"
                >
                  <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center text-xs font-extrabold text-[#C84B31] shadow-xs">
                    G
                  </span>
                  Đăng nhập bằng Google
                </button>

                <div className="flex items-center gap-3 text-[11px] font-semibold text-[#64748B]">
                  <div className="flex-1 h-px bg-[#E2E8F0]" />
                  <span>hoặc email</span>
                  <div className="flex-1 h-px bg-[#E2E8F0]" />
                </div>
              </>
            )}

            {/* Form Fields */}
            <div className="space-y-3">
              {authTab === 'signup' && (
                <div>
                  <label className="text-xs font-bold text-[#334155]">Họ và tên</label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nhập tên hiển thị của bạn"
                    className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3.5 py-3 text-xs text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#1B5E3F]/30"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-[#334155]">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Nhập địa chỉ email của bạn"
                  className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3.5 py-3 text-xs text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#1B5E3F]/30"
                />
              </div>

              {authTab !== 'forgot' && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#334155]">Mật khẩu</label>
                    {authTab === 'login' && (
                      <button
                        onClick={() => {
                          setAuthTab('forgot');
                          setNotice(null);
                        }}
                        className="text-xs font-bold text-[#1B5E3F]"
                      >
                        Quên mật khẩu
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1">
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập mật khẩu của bạn"
                      className="w-full rounded-xl bg-[#F4F6FA] pl-3.5 pr-10 py-3 text-xs text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#1B5E3F]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {authTab === 'signup' && (
                <div>
                  <label className="text-xs font-bold text-[#334155]">Xác nhận mật khẩu</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3.5 py-3 text-xs text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#1B5E3F]/30"
                  />
                </div>
              )}

              {notice && (
                <div
                  className={`p-3 rounded-2xl text-xs font-medium ${
                    notice.type === 'error'
                      ? 'bg-[#FBECE8] text-[#C84B31]'
                      : notice.type === 'success'
                      ? 'bg-[#E8F3ED] text-[#1B5E3F]'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {notice.text}
                  {pendingVerifyEmail && (
                    <button
                      onClick={async () => {
                        try {
                          await client.resendVerification(pendingVerifyEmail);
                          showToast('Đã gửi lại email xác thực!', 'success');
                        } catch (e: any) {
                          showToast(e?.message || 'Lỗi gửi lại email', 'error');
                        }
                      }}
                      className="block mt-1.5 underline font-bold"
                    >
                      Gửi lại email xác thực
                    </button>
                  )}
                </div>
              )}

              <button
                onClick={
                  authTab === 'login'
                    ? handleLogin
                    : authTab === 'signup'
                    ? handleSignup
                    : handleForgot
                }
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-[#1B5E3F] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {authTab === 'login'
                  ? 'Đăng nhập'
                  : authTab === 'signup'
                  ? 'Tạo tài khoản miễn phí'
                  : 'Gửi liên kết đặt lại mật khẩu'}
              </button>

              {authTab === 'forgot' && (
                <button
                  onClick={() => setAuthTab('login')}
                  className="w-full py-2 text-xs font-bold text-[#5E6B73]"
                >
                  Quay lại Đăng nhập
                </button>
              )}
            </div>
          </div>
        ) : (
          /* ================= LOGGED-IN ACCOUNT MANAGER ================= */
          <div className="space-y-4">
            {/* 4 Sub-tabs */}
            <div className="grid grid-cols-4 gap-1 bg-[#FAF7F2] p-1 rounded-2xl border border-[#EBE4D8] text-[11px] font-bold">
              {[
                { key: 'sync', label: 'Đồng bộ' },
                { key: 'profile', label: 'Hồ sơ' },
                { key: 'security', label: 'Bảo mật' },
                { key: 'config', label: 'Máy chủ' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setManageTab(t.key as any)}
                  className={`py-2 rounded-xl ${
                    manageTab === t.key ? 'bg-[#1B5E3F] text-white' : 'text-[#5E6B73]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {manageTab === 'sync' && (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#E8F3ED] border border-[#CBE4D5] flex items-center justify-between">
                  <div className="text-xs font-bold text-[#1B5E3F] flex items-center gap-1.5">
                    {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4 text-amber-600" />}
                    {syncStatus === 'syncing'
                      ? 'Đang đồng bộ lên Supabase...'
                      : !isOnline
                      ? `Mất kết nối (${offlineQueueCount} thay đổi chờ)`
                      : 'Đã đồng bộ Realtime đa thiết bị'}
                  </div>
                  <button
                    onClick={onManualSync}
                    className="px-2.5 py-1 rounded-xl bg-[#1B5E3F] text-white text-[11px] font-bold"
                  >
                    Đồng bộ ngay
                  </button>
                </div>

                {/* LocalStorage Migration Box */}
                {guestInfo.found && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <Database className="w-4 h-4" /> Phát hiện dữ liệu cục bộ chưa chuyển
                    </div>
                    <p className="text-[11px] text-amber-800">
                      Tìm thấy {guestInfo.deckCount} bộ thẻ ({guestInfo.cardCount} từ vựng) trong trình duyệt. Gộp thông minh lên tài khoản mà không trùng lặp.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={async () => {
                          const ok = await onMigrateGuest();
                          if (ok) setMigratedOk(true);
                        }}
                        className="flex-1 py-2 rounded-xl bg-[#1B5E3F] text-white text-xs font-bold"
                      >
                        Chuyển lên Supabase
                      </button>
                      {migratedOk && (
                        <button
                          onClick={onClearGuestLocal}
                          className="px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold"
                        >
                          Xóa bản cục bộ
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 12 Synced Data Groups */}
                <div className="grid grid-cols-2 gap-1.5">
                  {twelveGroups.map((g) => (
                    <div
                      key={g.label}
                      className="p-2 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] flex flex-col"
                    >
                      <span className="text-[10px] text-[#5E6B73]">{g.label}</span>
                      <span className="text-xs font-bold text-[#1B5E3F]">{g.val}</span>
                    </div>
                  ))}
                </div>

                {/* JSON Backup */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    onClick={onExportJson}
                    className="py-2.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-[#1B5E3F]" /> Xuất JSON
                  </button>
                  <button
                    onClick={() => importRef.current?.click()}
                    className="py-2.5 rounded-xl bg-[#FAF7F2] border border-[#EBE4D8] text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#1B5E3F]" /> Nhập JSON
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onImportJson(f);
                    }}
                  />
                </div>
              </div>
            )}

            {manageTab === 'profile' && (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#EBE4D8] text-xs space-y-1">
                  <div className="font-bold text-[#1F2933]">{session.user.email}</div>
                  <div className="text-[11px] text-[#1B5E3F] font-semibold">
                    {session.user.email_confirmed_at
                      ? '✓ Email đã xác thực'
                      : 'Chưa xác thực email'}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Tên hiển thị</label>
                  <input
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Cấp độ HSK mục tiêu</label>
                  <select
                    value={profileHsk}
                    onChange={(e) => setProfileHsk(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3 py-2.5 text-xs font-bold"
                  >
                    {['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'].map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={async () => {
                    try {
                      await client.updateUser(session.access_token, {
                        data: { full_name: profileName, hsk_target: profileHsk },
                      });
                      onUpdateProfile(profileName, profileHsk);
                      showToast('Đã cập nhật hồ sơ!', 'success');
                    } catch (e: any) {
                      showToast(e?.message || 'Lỗi cập nhật hồ sơ', 'error');
                    }
                  }}
                  className="w-full py-2.5 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold"
                >
                  Lưu thông tin cá nhân
                </button>
              </div>
            )}

            {manageTab === 'security' && (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#E8F3ED] border border-[#CBE4D5] text-xs text-[#1B5E3F] font-semibold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  Row Level Security (RLS) đang bật — Dữ liệu chỉ truy cập bởi user_id của bạn.
                </div>
                <div>
                  <label className="text-xs font-bold text-[#334155]">Đổi mật khẩu mới</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nhập mật khẩu mới (tối thiểu 6 ký tự)"
                    className="mt-1 w-full rounded-xl bg-[#F4F6FA] px-3 py-2.5 text-xs"
                  />
                </div>
                <button
                  onClick={async () => {
                    if (newPassword.length < 6) {
                      return showToast('Mật khẩu phải từ 6 ký tự trở lên', 'error');
                    }
                    try {
                      await client.updateUser(session.access_token, { password: newPassword });
                      setNewPassword('');
                      showToast('Đổi mật khẩu thành công!', 'success');
                    } catch (e: any) {
                      showToast(e?.message || 'Không thể đổi mật khẩu', 'error');
                    }
                  }}
                  className="w-full py-2.5 rounded-2xl bg-[#1B5E3F] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Cập nhật mật khẩu
                </button>
                <button
                  onClick={onSignOut}
                  className="w-full py-2.5 rounded-2xl bg-[#FBECE8] text-[#C84B31] text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-4 h-4" /> Đăng xuất (Cách ly dữ liệu tài khoản)
                </button>
              </div>
            )}

            {manageTab === 'config' && renderSupabaseConfigBox()}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 17. MAIN APPLICATION CONTAINER
// ============================================================================
function HanNguMainApp() {
  const [sbConfig, setSbConfig] = useState<SupabaseConfig>(() => loadInitialSupabaseConfig());
  const client = useMemo(() => new SupabaseCloudClient(sbConfig), [sbConfig]);

  const [session, setSession] = useState<SupabaseSession | null>(() =>
    safeLoad<SupabaseSession | null>(STORAGE_KEYS.SUPABASE_SESSION, null)
  );
  const [data, setData] = useState<UserLearningPayload>(() => {
    const guest = detectLocalGuestData();
    return guest.payload || createDefaultLearningPayload();
  });
  const [selectedDeckId, setSelectedDeckId] = useState<string>(() =>
    safeLoad(STORAGE_KEYS.ACTIVE_DECK, 'deck_hsk1')
  );

  const [activeTab, setActiveTab] = useState<TabKey>('study');
  const [reviewMode, setReviewMode] = useState(false);
  const [activeQuiz, setActiveQuiz] = useState<{ deckId: string; mode: number } | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMigrationBanner, setShowMigrationBanner] = useState(false);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(() =>
    safeLoad<UserLearningPayload[]>(STORAGE_KEYS.OFFLINE_QUEUE, []).length
  );
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );

  const isRemoteApplyRef = useRef(false);
  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Persist local guest data ONLY when NOT logged in (keeps account A isolated from B)
  useEffect(() => {
    if (!session) {
      safeSave(STORAGE_KEYS.GUEST_DATA, data);
    }
  }, [data, session]);

  useEffect(() => safeSave(STORAGE_KEYS.ACTIVE_DECK, selectedDeckId), [selectedDeckId]);

  // Handle Google OAuth redirect hash (#access_token=...)
  useEffect(() => {
    if (typeof window === 'undefined' || !client.isConfigured()) return;
    const hash = window.location.hash;
    if (hash && hash.includes('access_token=')) {
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token') || '';
      if (accessToken) {
        client
          .getUser(accessToken)
          .then((user) => {
            const sess: SupabaseSession = {
              access_token: accessToken,
              refresh_token: refreshToken,
              user,
            };
            setSession(sess);
            safeSave(STORAGE_KEYS.SUPABASE_SESSION, sess);
            window.history.replaceState(null, '', window.location.pathname);
            showToast('Đăng nhập Google thành công!', 'success');
          })
          .catch(() => {});
      }
    }
  }, [client, showToast]);

  // Auto-increment study time every 15 seconds while actively studying
  useEffect(() => {
    if (activeTab !== 'study' && !activeQuiz) return;
    const timer = window.setInterval(() => {
      setData((prev) => ({
        ...prev,
        study_time: {
          ...prev.study_time,
          totalStudySeconds: prev.study_time.totalStudySeconds + 15,
          updatedAt: Date.now(),
        },
        updatedAt: Date.now(),
      }));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activeTab, activeQuiz]);

  // Push payload to Supabase (or queue offline)
  const syncToServer = useCallback(
    async (payloadToSync: UserLearningPayload, manual = false): Promise<boolean> => {
      if (!session || !client.isConfigured()) return false;
      if (!isOnline) {
        const q = safeLoad<UserLearningPayload[]>(STORAGE_KEYS.OFFLINE_QUEUE, []);
        const nextQ = [...q.slice(-4), payloadToSync];
        safeSave(STORAGE_KEYS.OFFLINE_QUEUE, nextQ);
        setOfflineQueueCount(nextQ.length);
        setSyncStatus('offline');
        if (manual) showToast('Đang mất mạng — Đã lưu tạm vào hàng đợi đồng bộ!', 'info');
        return false;
      }
      setSyncStatus('syncing');
      try {
        await client.upsertLearningData(
          session.access_token,
          session.user.id,
          session.user.email,
          session.user.user_metadata?.full_name || '',
          payloadToSync
        );
        setSyncStatus('synced');
        if (manual) showToast('Đã đồng bộ dữ liệu lên máy chủ Supabase!', 'success');
        return true;
      } catch {
        setSyncStatus('error');
        if (manual) showToast('Lỗi đồng bộ máy chủ. Kiểm tra kết nối hoặc bảng SQL!', 'error');
        return false;
      }
    },
    [session, client, isOnline, showToast]
  );

  // Pull from Supabase on login + Realtime subscription + visibilitychange
  useEffect(() => {
    if (!session || !client.isConfigured()) return;
    let active = true;

    const pullCloud = async () => {
      setSyncStatus('syncing');
      try {
        const remote = await client.fetchLearningData(session.access_token, session.user.id);
        if (!active) return;
        if (remote?.payload && Array.isArray(remote.payload.decks)) {
          isRemoteApplyRef.current = true;
          setData(remote.payload);
          window.setTimeout(() => (isRemoteApplyRef.current = false), 400);
        } else {
          // Fresh account on server: initialize with starter decks (don't leak another user's state)
          const fresh = createDefaultLearningPayload();
          isRemoteApplyRef.current = true;
          setData(fresh);
          window.setTimeout(() => (isRemoteApplyRef.current = false), 400);
          await syncToServer(fresh, false);
        }
        setSyncStatus('synced');

        // Check if guest local data exists for migration
        const guest = detectLocalGuestData();
        if (guest.found) {
          setShowMigrationBanner(true);
        }
      } catch {
        if (active) setSyncStatus('offline');
      }
    };

    pullCloud();

    const unsubRealtime = client.subscribeRealtime(
      session.access_token,
      session.user.id,
      (remotePayload) => {
        isRemoteApplyRef.current = true;
        setData((local) => smartMergePayloads(local, remotePayload));
        setSyncStatus('synced');
        window.setTimeout(() => (isRemoteApplyRef.current = false), 400);
      }
    );

    const onVisibility = () => {
      if (document.visibilityState === 'visible') pullCloud();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      unsubRealtime();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [session?.user?.id, client]);

  // Auto-sync debounced on data changes when logged in
  useEffect(() => {
    if (!session || !client.isConfigured() || isRemoteApplyRef.current) return;
    const t = window.setTimeout(() => {
      syncToServer(data, false);
    }, 1000);
    return () => window.clearTimeout(t);
  }, [data, session, client, syncToServer]);

  // Online / Offline listeners + Flush Offline Queue
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      const q = safeLoad<UserLearningPayload[]>(STORAGE_KEYS.OFFLINE_QUEUE, []);
      if (q.length > 0 && session && client.isConfigured()) {
        const latest = q[q.length - 1];
        const ok = await syncToServer(latest, false);
        if (ok) {
          safeRemove(STORAGE_KEYS.OFFLINE_QUEUE);
          setOfflineQueueCount(0);
          showToast('Đã có mạng lại — Đồng bộ thành công hàng đợi!', 'success');
        }
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [session, client, syncToServer, showToast]);

  const guestInfo = useMemo(() => detectLocalGuestData(), [session, showMigrationBanner]);

  const handleMigrateGuest = async (): Promise<boolean> => {
    const g = detectLocalGuestData();
    if (!g.found || !g.payload) return false;
    const merged = smartMergePayloads(g.payload, data);
    setData(merged);
    const ok = await syncToServer(merged, false);
    if (ok) {
      showToast('Chuyển dữ liệu cục bộ lên Supabase thành công!', 'success');
      return true;
    }
    showToast('Chuyển dữ liệu thất bại. Dữ liệu cục bộ vẫn được giữ nguyên.', 'error');
    return false;
  };

  const handleClearGuestLocal = () => {
    safeRemove(STORAGE_KEYS.GUEST_DATA);
    safeRemove(STORAGE_KEYS.LEGACY_V5_DECKS);
    safeRemove(STORAGE_KEYS.LEGACY_DECKS);
    safeRemove(STORAGE_KEYS.LEGACY_STATE_V1);
    setShowMigrationBanner(false);
    showToast('Đã dọn sạch dữ liệu cục bộ khách (dữ liệu đã an toàn trên máy chủ).', 'info');
  };

  const handleSignOut = async () => {
    if (session) await client.signOut(session.access_token);
    safeRemove(STORAGE_KEYS.SUPABASE_SESSION);
    setSession(null);
    setSyncStatus('idle');
    setShowMigrationBanner(false);
    // Isolate state: reload local guest data or starter decks so Account B never sees Account A
    const g = detectLocalGuestData();
    setData(g.payload || createDefaultLearningPayload());
    showToast('Đã đăng xuất an toàn.', 'info');
  };

  const reviewCards = useMemo(
    () => data.decks.flatMap((d) => d.cards).filter((c) => c.status === 'review'),
    [data.decks]
  );

  const favoriteCards = useMemo(
    () => data.decks.flatMap((d) => d.cards).filter((c) => c.isFavorite),
    [data.decks]
  );

  const handleSwipeDecision = useCallback(
    (card: Flashcard, dir: 'left' | 'right', isReview: boolean, deckId: string, isLastCard: boolean) => {
      const today = getTodayKey();
      const yesterday = getDateKeyOffset(1);
      const isRight = dir === 'right';
      playUiSound(isRight ? 'right' : 'left', data.user_settings.uiSounds);

      setData((prev) => {
        const nextDecks = prev.decks.map((d) => ({
          ...d,
          cards: d.cards.map((c) =>
            c.id === card.id
              ? {
                  ...c,
                  status: (isRight ? 'mastered' : 'review') as 'mastered' | 'review',
                  reviewCount: c.reviewCount + 1,
                  updatedAt: Date.now(),
                }
              : c
          ),
        }));

        const deckObj = nextDecks.find((d) => d.id === deckId);
        let nextCompleted = prev.completed_lessons;
        if (isLastCard && !isReview && deckObj && !prev.completed_lessons.some((l) => l.deckId === deckId)) {
          nextCompleted = [
            ...prev.completed_lessons,
            { id: makeId('comp'), deckId, deckName: deckObj.name, completedAt: Date.now() },
          ];
        }

        const nextStreak =
          prev.study_time.lastStudyDate === today
            ? prev.study_time.streak
            : prev.study_time.lastStudyDate === yesterday
            ? prev.study_time.streak + 1
            : 1;

        const nextXp = prev.learning_level.xp + (isRight ? 10 : 5);

        return {
          ...prev,
          decks: nextDecks,
          completed_lessons: nextCompleted,
          answer_logs: [
            ...prev.answer_logs.slice(-299),
            {
              id: makeId('ans'),
              cardId: card.id,
              hanzi: card.hanzi,
              isCorrect: isRight,
              source: 'flashcard',
              timestamp: Date.now(),
            },
          ],
          study_history: [
            ...prev.study_history.slice(-99),
            {
              id: makeId('hist'),
              date: today,
              deckId,
              deckName: deckObj?.name || 'Ôn tập',
              cardsStudied: 1,
              durationSec: 15,
              timestamp: Date.now(),
            },
          ],
          topic_progress: computeTopicProgress(nextDecks),
          learning_level: {
            ...prev.learning_level,
            xp: nextXp,
            level: Math.max(1, Math.floor(nextXp / 100) + 1),
            updatedAt: Date.now(),
          },
          study_time: {
            ...prev.study_time,
            streak: nextStreak,
            lastStudyDate: today,
            dailyCounts: {
              ...prev.study_time.dailyCounts,
              [today]: (prev.study_time.dailyCounts[today] || 0) + 1,
            },
            updatedAt: Date.now(),
          },
          updatedAt: Date.now(),
        };
      });

      showToast(isRight ? '✅ Giữ nguyên / Đã thuộc' : '🔄 Lưu vào Ôn tập', isRight ? 'success' : 'error');
    },
    [data.user_settings.uiSounds, showToast]
  );

  const quizDeck = activeQuiz
    ? data.decks.find((d) => d.id === activeQuiz.deckId) || data.decks[0]
    : null;

  return (
    <div className="h-[100dvh] w-full max-w-md mx-auto flex flex-col overflow-hidden bg-[#FAF7F2] text-[#1F2933] shadow-xl relative select-none">
      <style>{`
        .perspective-1000 { perspective: 1000px; }
        .transform-style-3d { transform-style: preserve-3d; }
        .backface-hidden { backface-visibility: hidden; -webkit-backface-visibility: hidden; }
        .rotate-y-180 { transform: rotateY(180deg); }
        .flip-transition { transition: transform 400ms cubic-bezier(0.22, 1, 0.36, 1); }
      `}</style>

      {/* HEADER */}
      <header className="h-[52px] shrink-0 px-3 bg-[#FAF7F2] border-b border-[#EBE4D8] flex items-center justify-between z-20">
        <button
          onClick={() => {
            setActiveQuiz(null);
            setReviewMode(false);
            setActiveTab('study');
          }}
          className="flex items-center gap-1.5"
        >
          <div className="w-8 h-8 rounded-xl bg-[#1B5E3F] text-white flex items-center justify-center font-bold text-base">
            汉
          </div>
          <span className="font-bold text-sm text-[#1F2933]">
            HánNgữ <span className="text-[#1B5E3F]">Card</span>
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          {/* Streak */}
          <div className="flex items-center gap-0.5 px-2 py-1 rounded-full bg-[#FBECE8] text-[11px] font-bold text-[#C84B31]">
            <Flame className="w-3 h-3" />
            <span>{data.study_time.streak}</span>
          </div>

          {/* Live Sync Status Indicator */}
          {session && (
            <button
              onClick={() => setShowAccount(true)}
              className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 border ${
                !isOnline || syncStatus === 'offline'
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : syncStatus === 'syncing'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-[#E8F3ED] border-[#CBE4D5] text-[#1B5E3F]'
              }`}
              title="Trạng thái đồng bộ đám mây"
            >
              {!isOnline || syncStatus === 'offline' ? (
                <>
                  <CloudOff className="w-3 h-3" />
                  <span>{offlineQueueCount > 0 ? `Chờ (${offlineQueueCount})` : 'Offline'}</span>
                </>
              ) : syncStatus === 'syncing' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Đang lưu</span>
                </>
              ) : (
                <>
                  <Cloud className="w-3 h-3" />
                  <span>Đã lưu</span>
                </>
              )}
            </button>
          )}

          {/* Account / Login Button */}
          <button
            onClick={() => setShowAccount(true)}
            className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-bold ${
              session
                ? 'bg-[#E8F3ED] border-[#CBE4D5] text-[#1B5E3F]'
                : 'bg-white border-[#EBE4D8] text-[#1F2933]'
            }`}
          >
            {session ? (
              <span className="w-4 h-4 rounded-full bg-[#1B5E3F] text-white text-[9px] flex items-center justify-center">
                {(session.user.user_metadata?.full_name || session.user.email)[0]?.toUpperCase()}
              </span>
            ) : (
              <>
                <User className="w-3.5 h-3.5 text-[#1B5E3F]" />
                <span>Đăng nhập</span>
              </>
            )}
          </button>

          {/* Settings */}
          <button
            onClick={() => setShowSettings(true)}
            className="p-1.5 rounded-full bg-white border border-[#EBE4D8] text-[#1F2933]"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* MIGRATION BANNER AFTER LOGIN */}
      {session && showMigrationBanner && guestInfo.found && (
        <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-amber-900 truncate">
            Phát hiện {guestInfo.cardCount} thẻ cục bộ cũ!
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setShowAccount(true)}
              className="px-2.5 py-1 rounded-lg bg-[#1B5E3F] text-white font-bold"
            >
              Chuyển lên Cloud
            </button>
            <button
              onClick={() => setShowMigrationBanner(false)}
              className="p-1 text-amber-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        {activeQuiz && quizDeck ? (
          <QuizView
            deck={quizDeck}
            mode={activeQuiz.mode}
            uiSounds={data.user_settings.uiSounds}
            onAnswerLog={(card, isCorrect) => {
              setData((prev) => ({
                ...prev,
                answer_logs: [
                  ...prev.answer_logs.slice(-299),
                  {
                    id: makeId('qans'),
                    cardId: card.id,
                    hanzi: card.hanzi,
                    isCorrect,
                    source: 'quiz',
                    timestamp: Date.now(),
                  },
                ],
                updatedAt: Date.now(),
              }));
            }}
            onComplete={(score, total) => {
              const acc = total > 0 ? Math.round((score / total) * 100) : 0;
              setData((prev) => {
                const nextXp = prev.learning_level.xp + score * 15;
                return {
                  ...prev,
                  quiz_results: [
                    ...prev.quiz_results.slice(-99),
                    {
                      id: makeId('qr'),
                      deckId: quizDeck.id,
                      deckName: quizDeck.name,
                      mode: activeQuiz.mode,
                      score,
                      total,
                      accuracy: acc,
                      timestamp: Date.now(),
                    },
                  ],
                  exercise_history: [
                    ...prev.exercise_history.slice(-99),
                    {
                      id: makeId('ex'),
                      type: 'quiz',
                      hanzi: quizDeck.name,
                      score: acc,
                      timestamp: Date.now(),
                    },
                  ],
                  learning_level: {
                    ...prev.learning_level,
                    xp: nextXp,
                    level: Math.max(1, Math.floor(nextXp / 100) + 1),
                    updatedAt: Date.now(),
                  },
                  updatedAt: Date.now(),
                };
              });
            }}
            onClose={() => setActiveQuiz(null)}
          />
        ) : activeTab === 'study' ? (
          <StudyView
            decks={data.decks}
            selectedDeckId={selectedDeckId}
            setSelectedDeckId={setSelectedDeckId}
            inProgressMap={data.in_progress_lessons}
            reviewMode={reviewMode}
            setReviewMode={setReviewMode}
            reviewCards={reviewCards}
            settings={data.user_settings}
            onSwipeDecision={handleSwipeDecision}
            onUndoSwipe={(undo) => {
              setData((prev) => ({
                ...prev,
                decks: prev.decks.map((d) => ({
                  ...d,
                  cards: d.cards.map((c) =>
                    c.id === undo.cardId
                      ? { ...c, status: undo.prevStatus, reviewCount: undo.prevReviewCount }
                      : c
                  ),
                })),
                updatedAt: Date.now(),
              }));
              showToast('↩ Đã hoàn tác thẻ vừa kéo', 'info');
            }}
            onToggleFavorite={(cardId) => {
              setData((prev) => {
                const nextDecks = prev.decks.map((d) => ({
                  ...d,
                  cards: d.cards.map((c) =>
                    c.id === cardId ? { ...c, isFavorite: !c.isFavorite, updatedAt: Date.now() } : c
                  ),
                }));
                const favIds = nextDecks.flatMap((d) => d.cards).filter((c) => c.isFavorite).map((c) => c.id);
                return { ...prev, decks: nextDecks, favorite_cards: favIds, updatedAt: Date.now() };
              });
            }}
            onLogExercise={(type, hanzi, score) => {
              setData((prev) => ({
                ...prev,
                exercise_history: [
                  ...prev.exercise_history.slice(-99),
                  { id: makeId('ex'), type, hanzi, score, timestamp: Date.now() },
                ],
                updatedAt: Date.now(),
              }));
            }}
            onUpdateInProgress={(deckId, cardIndex) => {
              setData((prev) => ({
                ...prev,
                in_progress_lessons: {
                  ...prev.in_progress_lessons,
                  [deckId]: { deckId, cardIndex, updatedAt: Date.now() },
                },
                updatedAt: Date.now(),
              }));
            }}
          />
        ) : activeTab === 'create' ? (
          <CreateView
            decks={data.decks}
            onAddCards={(deckId, newCards) => {
              setData((prev) => {
                const nextDecks = prev.decks.map((d) =>
                  d.id === deckId
                    ? { ...d, cards: [...newCards, ...d.cards], updatedAt: Date.now() }
                    : d
                );
                return {
                  ...prev,
                  decks: nextDecks,
                  topic_progress: computeTopicProgress(nextDecks),
                  updatedAt: Date.now(),
                };
              });
              showToast(`Đã thêm ${newCards.length} thẻ mới!`, 'success');
              setSelectedDeckId(deckId);
              setReviewMode(false);
              setActiveTab('study');
            }}
            showToast={showToast}
          />
        ) : activeTab === 'review' ? (
          <ReviewView
            data={data}
            reviewCards={reviewCards}
            favoriteCards={favoriteCards}
            onStartReview={() => {
              setReviewMode(true);
              setActiveTab('study');
            }}
            onStartQuiz={(deckId, mode) => setActiveQuiz({ deckId, mode })}
          />
        ) : (
          <DecksView
            data={data}
            onUpdateDecks={(updater) => {
              setData((prev) => {
                const nextDecks = updater(prev.decks);
                return {
                  ...prev,
                  decks: nextDecks,
                  topic_progress: computeTopicProgress(nextDecks),
                  updatedAt: Date.now(),
                };
              });
            }}
            showToast={showToast}
            onStudyDeck={(id) => {
              setSelectedDeckId(id);
              setReviewMode(false);
              setActiveTab('study');
            }}
            onQuizDeck={(id) => setActiveQuiz({ deckId: id, mode: 1 })}
          />
        )}
      </main>

      {/* BOTTOM NAVIGATION */}
      <nav className="h-[60px] shrink-0 bg-white border-t border-[#EBE4D8] grid grid-cols-4 px-2 z-20">
        {[
          { key: 'create' as TabKey, label: 'Tạo thẻ', icon: Sparkles },
          { key: 'study' as TabKey, label: 'Học thẻ', icon: Layers },
          { key: 'review' as TabKey, label: 'Ôn tập', icon: RotateCcw },
          { key: 'decks' as TabKey, label: 'Bộ thẻ', icon: BookOpen },
        ].map((item) => {
          const Icon = item.icon;
          const active = !activeQuiz && activeTab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                stopChineseAudio();
                setActiveQuiz(null);
                setActiveTab(item.key);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 ${
                active ? 'text-[#1B5E3F]' : 'text-[#5E6B73]'
              }`}
            >
              <div className={`px-3 py-1 rounded-full relative ${active ? 'bg-[#E8F3ED]' : ''}`}>
                <Icon className="w-5 h-5" />
                {item.key === 'review' && reviewCards.length > 0 && (
                  <span className="absolute -top-0.5 right-1 w-2 h-2 rounded-full bg-[#C84B31]" />
                )}
              </div>
              <span className={`text-[11px] ${active ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* TOAST */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[86%] max-w-xs pointer-events-none">
          <div
            className={`px-4 py-2 rounded-2xl shadow-lg text-xs font-bold text-center text-white ${
              toast.type === 'error'
                ? 'bg-[#C84B31]'
                : toast.type === 'success'
                ? 'bg-[#1B5E3F]'
                : 'bg-[#1F2933]'
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {/* ACCOUNT & SUPABASE MODAL */}
      {showAccount && (
        <AccountModal
          session={session}
          sbConfig={sbConfig}
          onSaveConfig={(cfg) => {
            setSbConfig(cfg);
            safeSave(STORAGE_KEYS.SUPABASE_CFG, cfg);
          }}
          client={client}
          data={data}
          syncStatus={syncStatus}
          offlineQueueCount={offlineQueueCount}
          isOnline={isOnline}
          guestInfo={guestInfo}
          onAuthSuccess={(sess) => {
            setSession(sess);
            safeSave(STORAGE_KEYS.SUPABASE_SESSION, sess);
            showToast('Đăng nhập thành công! Đang đồng bộ dữ liệu...', 'success');
          }}
          onSignOut={handleSignOut}
          onManualSync={() => syncToServer(data, true)}
          onMigrateGuest={handleMigrateGuest}
          onClearGuestLocal={handleClearGuestLocal}
          onUpdateProfile={(name, hskTarget) => {
            setData((prev) => ({
              ...prev,
              learning_level: { ...prev.learning_level, hskTarget, updatedAt: Date.now() },
              updatedAt: Date.now(),
            }));
            if (session) {
              const nextSess = {
                ...session,
                user: {
                  ...session.user,
                  user_metadata: { ...session.user.user_metadata, full_name: name, hsk_target: hskTarget },
                },
              };
              setSession(nextSess);
              safeSave(STORAGE_KEYS.SUPABASE_SESSION, nextSess);
            }
          }}
          onExportJson={() => {
            try {
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `hanngu-backup-${getTodayKey()}.json`;
              a.click();
              URL.revokeObjectURL(url);
              showToast('Đã xuất file sao lưu JSON', 'success');
            } catch {
              showToast('Không thể xuất file', 'error');
            }
          }}
          onImportJson={(file) => {
            const reader = new FileReader();
            reader.onload = () => {
              try {
                const parsed = JSON.parse(String(reader.result));
                if (Array.isArray(parsed.decks)) {
                  setData((prev) => smartMergePayloads(parsed, prev));
                  showToast('Đã nhập & gộp dữ liệu từ file JSON!', 'success');
                }
              } catch {
                showToast('File JSON không hợp lệ', 'error');
              }
            };
            reader.readAsText(file);
          }}
          showToast={showToast}
          onClose={() => setShowAccount(false)}
        />
      )}

      {/* SETTINGS MODAL */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-3">
              <div className="font-bold text-sm text-[#1F2933]">Cài đặt ứng dụng</div>
              <button onClick={() => setShowSettings(false)} className="p-1.5 rounded-full bg-[#FAF7F2]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between">
                <span className="font-semibold">Tự động phát âm khi chuyển thẻ</span>
                <input
                  type="checkbox"
                  checked={data.user_settings.autoPlayAudio}
                  onChange={(e) =>
                    setData((p) => ({
                      ...p,
                      user_settings: { ...p.user_settings, autoPlayAudio: e.target.checked, updatedAt: Date.now() },
                      updatedAt: Date.now(),
                    }))
                  }
                  className="accent-[#1B5E3F] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between">
                <span className="font-semibold">Âm thanh hiệu ứng (lật / vuốt thẻ)</span>
                <input
                  type="checkbox"
                  checked={data.user_settings.uiSounds}
                  onChange={(e) =>
                    setData((p) => ({
                      ...p,
                      user_settings: { ...p.user_settings, uiSounds: e.target.checked, updatedAt: Date.now() },
                      updatedAt: Date.now(),
                    }))
                  }
                  className="accent-[#1B5E3F] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between">
                <span className="font-semibold">Hiện icon minh họa ở mặt trước</span>
                <input
                  type="checkbox"
                  checked={data.user_settings.showFrontEmoji}
                  onChange={(e) =>
                    setData((p) => ({
                      ...p,
                      user_settings: { ...p.user_settings, showFrontEmoji: e.target.checked, updatedAt: Date.now() },
                      updatedAt: Date.now(),
                    }))
                  }
                  className="accent-[#1B5E3F] w-4 h-4"
                />
              </label>

              <div className="space-y-1">
                <div className="flex justify-between font-semibold">
                  <span>Tốc độ đọc chuẩn</span>
                  <span className="text-[#1B5E3F]">{data.user_settings.speechRate.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.2}
                  step={0.05}
                  value={data.user_settings.speechRate}
                  onChange={(e) =>
                    setData((p) => ({
                      ...p,
                      user_settings: { ...p.user_settings, speechRate: Number(e.target.value), updatedAt: Date.now() },
                      updatedAt: Date.now(),
                    }))
                  }
                  className="w-full accent-[#1B5E3F]"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HanNguMainApp />
    </ErrorBoundary>
  );
}