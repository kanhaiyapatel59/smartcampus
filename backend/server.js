const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const path = require('path');
const fs = require('fs');
const http = require('http');
const socketIo = require('socket.io');
const { sanitizeInput, mongoSanitize, createRateLimit } = require('./middleware/security');
require('dotenv').config();

const connectDB = require('./config/database');

const app = express();
const server = http.createServer(app);

// Allowed origins for CORS
const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  if (process.env.NODE_ENV !== 'production') return true;
  if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) return true;
  if (origin.endsWith('.vercel.app')) return true;
  if (origin.includes('localhost') || origin.includes('127.0.0.1')) return true;
  return true;
};

// Socket.io setup
const io = socketIo(server, {
  cors: {
    origin: (origin, callback) => callback(null, true),
    credentials: true
  }
});

// Store connected users
const connectedUsers = new Map();

io.on('connection', (socket) => {
  console.log('New client connected:', socket.id);

  socket.on('register', (userId) => {
    connectedUsers.set(userId, socket.id);
    console.log(`User ${userId} registered with socket ${socket.id}`);
  });

  socket.on('disconnect', () => {
    for (const [userId, socketId] of connectedUsers.entries()) {
      if (socketId === socket.id) {
        connectedUsers.delete(userId);
        console.log(`User ${userId} disconnected`);
        break;
      }
    }
  });
});

// Make io accessible to routes
app.set('io', io);
app.set('connectedUsers', connectedUsers);

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

// Connect to MongoDB
connectDB();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
}));

app.use(cors({
  origin: (origin, callback) => callback(null, true),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Compression middleware
app.use(compression());

// Rate limiting
const generalLimiter = createRateLimit(15 * 60 * 1000, 100, 'Too many requests, please try again later');
const authLimiter = createRateLimit(15 * 60 * 1000, 50, 'Too many authentication attempts, please try again later');

app.use(generalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Body parser middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Security middleware
app.use(mongoSanitize());
app.use(sanitizeInput);

const { errorHandler, notFound } = require('./middleware/errorHandler');

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/requests', require('./routes/requests'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/notifications', require('./routes/notifications'));

app.get('/api/seed', async (req, res) => {
  try {
    const User = require('./models/User');
    const ServiceRequest = require('./models/ServiceRequest');
    const bcrypt = require('bcryptjs');

    await User.deleteMany({});
    await ServiceRequest.deleteMany({});

    const users = [
      {
        name: 'Admin User',
        email: 'admin@campus.edu',
        password: await bcrypt.hash('admin123', 12),
        role: 'admin',
        department: 'Administration',
        phone: '9876543210'
      },
      {
        name: 'John Student',
        email: 'john.student@campus.edu',
        password: await bcrypt.hash('student123', 12),
        role: 'student',
        department: 'Computer Science',
        phone: '9876543211',
        studentId: 'CS2024001'
      },
      {
        name: 'Dr. Sarah Faculty',
        email: 'sarah.faculty@campus.edu',
        password: await bcrypt.hash('faculty123', 12),
        role: 'faculty',
        department: 'Mathematics',
        phone: '9876543212',
        employeeId: 'FAC2024001'
      },
      {
        name: 'Mike Technician',
        email: 'mike.tech@campus.edu',
        password: await bcrypt.hash('tech123', 12),
        role: 'technician',
        department: 'IT Support',
        phone: '9876543213',
        employeeId: 'TECH2024001'
      }
    ];

    const createdUsers = await User.insertMany(users);

    const requests = [
      {
        requestId: 'REQ2024001',
        userId: createdUsers[1]._id,
        title: 'WiFi Connection Issue in Library',
        description: 'Unable to connect to campus WiFi in the main library.',
        category: 'it_support',
        priority: 'medium',
        status: 'pending',
        location: 'Main Library - 2nd Floor',
        urgencyLevel: 'normal'
      },
      {
        requestId: 'REQ2024002',
        userId: createdUsers[2]._id,
        title: 'Projector Not Working',
        description: 'Classroom projector is not displaying properly.',
        category: 'maintenance',
        priority: 'high',
        status: 'in_progress',
        location: 'Academic Block - Room 301',
        assignedTo: createdUsers[3]._id,
        urgencyLevel: 'urgent'
      }
    ];

    await ServiceRequest.insertMany(requests);

    res.json({ success: true, message: 'Database seeded successfully on Atlas!' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/', (req, res) => {
  res.json({ 
    message: 'Smart Campus Service Request System API',
    version: '1.0.0',
    status: 'Running',
    timestamp: new Date().toISOString()
  });
});

// Error handling middleware
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 8000;

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});