const { app, BrowserWindow } = require('electron');
const path = require('path');
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');

const PORT = 3000;
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const MEDIA_DB = path.join(__dirname, 'media.json');

// 初始化目录和数据库
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR);
if (!fs.existsSync(MEDIA_DB)) fs.writeFileSync(MEDIA_DB, '[]');

// 配置文件上传
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});

const upload = multer({ 
  storage,
  limits: { fileSize: 100 * 1024 * 1024 } // 100MB
});

// 创建 Express 应用
const server = express();
server.use(cors());
server.use(express.json());
server.use(express.static('public'));

// API: 获取媒体列表
server.get('/media', (req, res) => {
  const data = JSON.parse(fs.readFileSync(MEDIA_DB));
  res.json(data);
});

// API: 获取单个媒体详情 (含歌词)
server.get('/media/:id', (req, res) => {
  const data = JSON.parse(fs.readFileSync(MEDIA_DB));
  const media = data.find(m => m.id == req.params.id);
  if (!media) return res.status(404).json({ error: 'Not found' });

  // 尝试读取同名 .lrc 文件
  let lyrics = [];
  const baseName = path.basename(media.filename, path.extname(media.filename));
  const lrcPath = path.join(UPLOADS_DIR, baseName + '.lrc');
  
  if (fs.existsSync(lrcPath)) {
    const lrcContent = fs.readFileSync(lrcPath, 'utf-8');
    lyrics = parseLRC(lrcContent);
  }

  res.json({ ...media, lyrics });
});

// API: 上传媒体（支持同时上传一个媒体文件和一个歌词文件）
server.post('/upload', upload.fields([
  { name: 'media', maxCount: 1 },
  { name: 'lyrics', maxCount: 1 }
]), (req, res) => {
  const mediaFile = req.files && req.files.media ? req.files.media[0] : null;
  if (!mediaFile) return res.status(400).json({ error: 'No file uploaded' });

  const data = JSON.parse(fs.readFileSync(MEDIA_DB));
  const baseTitle = mediaFile.originalname.replace(/\.[^.]+$/, '');
  const newMedia = {
    id: Date.now(),
    title: baseTitle,
    filename: mediaFile.filename,
    type: mediaFile.mimetype.startsWith('video') ? 'video' : 'audio',
    size: mediaFile.size,
    createdAt: new Date().toISOString()
  };

  // 若同时上传了歌词，重命名为与媒体同名的 .lrc，方便自动关联
  const lyricsFile = req.files && req.files.lyrics ? req.files.lyrics[0] : null;
  if (lyricsFile) {
    const baseName = mediaFile.filename.replace(/\.[^.]+$/, '');
    const targetPath = path.join(UPLOADS_DIR, baseName + '.lrc');
    fs.renameSync(lyricsFile.path, targetPath);
  }

  data.push(newMedia);
  fs.writeFileSync(MEDIA_DB, JSON.stringify(data, null, 2));

  res.json(newMedia);
});

// API: 上传歌词
server.post('/upload-lyrics', upload.single('lyrics'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  res.json({ success: true, filename: req.file.filename });
});

// 静态文件服务
server.use('/uploads', express.static(UPLOADS_DIR));

// LRC 解析器
function parseLRC(lrcText) {
  const lines = lrcText.split('\n');
  const result = [];
  const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/g;

  for (const line of lines) {
    const timeMatch = [...line.matchAll(timeRegex)];
    if (timeMatch.length > 0) {
      const text = line.replace(timeRegex, '').trim();
      if (text) {
        timeMatch.forEach(match => {
          const min = parseInt(match[1]);
          const sec = parseInt(match[2]);
          const ms = parseInt(match[3]);
          const time = min * 60 + sec + ms / (match[3].length === 3 ? 1000 : 100);
          result.push({ time, text });
        });
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    },
    icon: path.join(__dirname, 'icon.png'),
    title: '本地播放器'
  });

  // 启动 Express 服务器
  server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  // 加载前端页面
  mainWindow.loadURL(`http://localhost:${PORT}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
