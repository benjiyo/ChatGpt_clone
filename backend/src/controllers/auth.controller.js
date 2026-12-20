import * as authService from '../services/auth.service.js';
import AppError from '../utils/AppError.js';

export function getAuthConfig(req, res) {
  res.status(200).json({
    success: true,
    data: {
      googleClientId: process.env.GOOGLE_CLIENT_ID || null,
    },
  });
}

export async function googleLogin(req, res, next) {
  try {
    const { credential } = req.body || {};
    const data = await authService.loginWithGoogleCredential(credential);
    res.status(200).json({
      success: true,
      message: 'Signed in with Google.',
      data,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req, res, next) {
  try {
    const user = await authService.getUserById(req.user.id);
    if (!user) {
      return next(new AppError('User not found.', 404));
    }
    res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (err) {
    next(err);
  }
}
