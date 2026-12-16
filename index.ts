import express, { Request, Response } from 'express';
import path from 'path';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { pool } from './db';  // db.tsで作成したNeonへの接続を利用する

// TODOアプリ
import todoRouter from './src/apps/todo/todoRouter';
import todoViewRouter from './src/apps/todo/todoViewRouter';
import aiRouter from './src/apps/ai/aiRouter';
import aiViewRouter from './src/apps/ai/aiViewRouter';
import aiV2Router from './src/apps/ai/v2/aiV2Router';
import aiV2ViewRouter from './src/apps/ai/v2/aiV2ViewRouter';
// リアルタイムチャット
import chatViewRouter from './src/apps/chat/chatViewRouter';
import { registerChatSocket } from './src/apps/chat/chatSocketHandlers';
import { MAX_EVENT_BYTES, SOCKET_PATH } from './src/apps/chat/chatConfig';

const app = express(); // Expressアプリケーションを作成


// ------------------------------
// Expressの基本設定
// ------------------------------
app.use(express.urlencoded({ extended: true })); // フォームから送信されたデータを受け取れるようにする
app.use(express.static(path.join(process.cwd(), 'public'))); // CSSや画像などの静的ファイルを公開する
app.set('view engine', 'ejs'); // テンプレートエンジンにEJSを設定
app.set('views', path.join(process.cwd(), 'views')); // EJSファイルを保存するフォルダーを指定


// ------------------------------
// ルーティング
// ------------------------------


// 「/」にアクセスされたときの処理
app.get('/', (req: Request, res: Response): void => {
  res.render('index');
});

// Neonへの接続を行いSELECT文で確認する
app.get('/api/db-check', async (_req, res) => {
  try {
    const result = await pool.query('SELECT 1 AS connection_test');
    res.json({
      status: 'ok',
      database: result.rows[0].connection_test === 1 ? 'connected' : 'error',
    });
  } catch (error) {
    console.error('DB接続確認に失敗しました', error);
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

type Product = { id: number; name: string; price: number };

app.get('/db-sample', async (_req, res) => {
  try {
    const result = await pool.query<Product>(
      'SELECT id, name, price FROM products ORDER BY id'
    );
    res.render('db-sample', { products: result.rows });
  } catch (error) {
    console.error('商品一覧の取得に失敗しました', error);
    res.status(503).send('商品一覧を表示できません');
  }
});

// TODOアプリ
app.use('/todo', todoViewRouter); // 画面
app.use('/api/v1/todos', todoRouter); // API
app.use('/ai', aiViewRouter); // AIアプリ 画面
app.use('/api/v1/ai', aiRouter); // AIアプリ API
app.use('/ai/v2', aiV2ViewRouter); // AIアプリ V2 画面
app.use('/api/ai/v2', aiV2Router); // AIアプリ V2 API
app.use('/chat', chatViewRouter); // リアルタイムチャット 画面（Socket.IO は下の server に組み込む）

// ------------------------------
// HTTPサーバーと Socket.IO（doc/chat/03_design.md DES-CHAT-003）
// 待ち受け（listen）は local.ts だけで行う。ここで listen すると同じポートで二重に待ち受けてしまう。
// Vercel はこの server を使う。
// ------------------------------
const server = createServer(app);

const io = new Server(server, {
  path: SOCKET_PATH, // /api/chat/socket.io
  transports: ['websocket'], // HTTP long-polling は使わない
  serveClient: true, // ブラウザ用のライブラリを同じ版で配信する
  maxHttpBufferSize: MAX_EVENT_BYTES,
});
registerChatSocket(io);

export default server;
