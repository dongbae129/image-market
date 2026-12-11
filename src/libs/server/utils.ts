import { JwtPayload } from 'jsonwebtoken';
import multer from 'multer';
import type { NextApiRequest, NextApiResponse } from 'next';
// import  { NextHandler } from 'next-connect';
import path from 'path';
import { checkAuth, checkAuthResponse } from '@libs/server/auth';
import dayjs from 'dayjs';
import fs from 'fs';
import { Request, Response } from 'express';
import { Product } from '@prisma/client';
export interface ResponseType {
  ok: boolean;
  [key: string]: unknown;
}
export interface TokenPayload extends JwtPayload {
  id: number;
  type: number;
}
export const storage = multer.diskStorage({
  destination: function (req: Request, file, cb) {
    cb(null, './public/uploads');
  },
  filename: function (req: Request & { filename?: string }, file, cb) {
    file.originalname = Buffer.from(file.originalname, 'latin1').toString(
      'utf8'
    );

    // const encodedName = encodeURIComponent(file.originalname);
    const encodedName = file.originalname;
    const ext = path.extname(encodedName);
    const basename = path.basename(encodedName, ext);
    const filename = basename + new Date().valueOf() + ext;
    req.filename = filename;

    cb(null, filename);
  }
});

export const fileFilter = (
  req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  const ext = path.extname(file.originalname);
  if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') {
    return cb(new Error('png, jpg만 업로드 가능합니다'));
  }
  cb(null, true);
};
export const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 20 * 1024 * 1024
    // fileSize: 1024
  }
});
export const imgDelete = (url: string) => {
  let state = {
    nowater: false,
    water: false
  };
  if (fs.existsSync(`public/uploads/${url}`)) {
    try {
      fs.unlinkSync(`public/uploads/${url}`);
      state = {
        ...state,
        nowater: true
      };
      if (fs.existsSync(`public/watermark/watermark_${url}`)) {
        fs.unlinkSync(`public/watermark/watermark_${url}`);
      }
      state = {
        ...state,
        water: true
      };
      return state;
    } catch (error) {
      console.error(error, 'fail to unlinkSync file image');
      return state;
    }
  }
  return state;
};

// export const nc = nextConnect({
//   onError: (err, req: Request, res: NextApiResponse<ResponseType>) => {
//     console.error(err.stack);
//     res.statusCode = 500;
//     res.statusMessage = 'Something broke';
//   },
//   onNoMatch: (req, res) => {
//     res.statusCode = 404;
//     res.statusMessage = 'Page is not found';
//   }
// });
interface LogedInType extends NextApiRequest {
  auth: checkAuthResponse;
}
export const isLogedIn = async (
  req: LogedInType,
  res: NextApiResponse<ResponseType>,
  next: () => void
) => {
  const auth = await checkAuth();

  console.log(auth, 'Auth');
  if (auth?.checkError) {
    res.status(401).json({
      ok: false,
      message: 'login middleware test false',
      auth
    });
  } else {
    req.auth = { re: false, ac: false, ...auth };
    next();
  }
};

export const upLoader = (
  req: Request,
  res: Response<ResponseType>
  // next: NextHandler
) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      console.error(err, 'multererror');
      return res.status(500).json({
        ok: false,
        message: 'multer error'
      });
    }
    // next();
  });
};

export const dbNow = (): Date => dayjs().add(9, 'hour').toDate();

export const timeForToday = (value: string | number | Date) => {
  const today = new Date();
  const timeValue = new Date(value);

  const betweenTime = Math.floor(
    (today.getTime() - timeValue.getTime()) / 1000 / 60
  );
  if (betweenTime < 1) return '방금전';
  if (betweenTime < 60) {
    return `${betweenTime}분전`;
  }

  const betweenTimeHour = Math.floor(betweenTime / 60);
  if (betweenTimeHour < 24) {
    return `${betweenTimeHour}시간전`;
  }

  const betweenTimeDay = Math.floor(betweenTime / 60 / 24);
  if (betweenTimeDay < 365) {
    return `${betweenTimeDay}일전`;
  }

  return `${Math.floor(betweenTimeDay / 365)}년전`;
};
export const validateFormData = (
  formData: FormData,
  requiredFields: string[]
): string[] => {
  const missingFields = requiredFields.filter((field) => !formData.get(field));
  return missingFields;
};

export const timeFailed = (product: Product) => {
  if (product.status === 'READY') return 'R';
  else if (product.status === 'FAILED') return 'F';
  else {
    const now = new Date().getTime();
    const createdTime = new Date(product.createdAt).getTime();

    // 10분(600,000 밀리초) 초과 여부 계산
    const isExpired = now - createdTime > 600000;

    // Lazy Evaluation (최종 상태 결정)
    const isLazyFailed = product.status === 'PROCESSING' && isExpired;

    // 프론트엔드로 렌더링할 때 내려주는 최종 데이터
    return isLazyFailed ? 'F' : 'P';
  }
};
