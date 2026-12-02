import { Router } from 'express';
import adminRoutes from './admin.routes';
import authRoutes from './auth.routes';
import chatRoutes from './chat.routes';
import commentRoutes from './comment.routes';
import { mediaRouter, notificationRouter, reportRouter } from './misc.routes';
import postRoutes from './post.routes';
import userRoutes from './user.routes';

const api = Router();

api.use('/auth', authRoutes);
api.use('/users', userRoutes);
api.use('/posts', postRoutes);
api.use('/comments', commentRoutes);
api.use('/chat', chatRoutes);
api.use('/media', mediaRouter);
api.use('/notifications', notificationRouter);
api.use('/reports', reportRouter);
api.use('/admin', adminRoutes);

export default api;
