import type { NextFunction, Request, Response } from "express";
import { HelpVideoService } from "./help-video.service.js";

export const HelpVideoController = {
  listPublic: async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const videos = await HelpVideoService.listPublic();
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json({ videos });
    } catch (error) {
      next(error);
    }
  },

  listAdmin: async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const videos = await HelpVideoService.listAdmin();
      res.json({ videos });
    } catch (error) {
      next(error);
    }
  },

  uploadVideo: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const moduleId = String(req.params.moduleId || "");
      const lang = String(req.params.lang || "");
      const duration =
        typeof req.body?.duration === "string" ? req.body.duration : undefined;

      const video = await HelpVideoService.uploadVideo(
        moduleId,
        lang,
        req.file,
        duration,
      );

      res.status(200).json({
        message: `Vidéo ${lang === "wo" ? "Wolof" : "Français"} enregistrée avec succès.`,
        video,
      });
    } catch (error) {
      next(error);
    }
  },

  updateDuration: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const moduleId = String(req.params.moduleId || "");
      const duration =
        typeof req.body?.duration === "string" ? req.body.duration : null;

      const video = await HelpVideoService.updateDuration(moduleId, duration);
      res.json({
        message: "Durée mise à jour.",
        video,
      });
    } catch (error) {
      next(error);
    }
  },

  deleteVideo: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const moduleId = String(req.params.moduleId || "");
      const lang = String(req.params.lang || "");

      const video = await HelpVideoService.deleteVideo(moduleId, lang);
      res.json({
        message: `Vidéo ${lang === "wo" ? "Wolof" : "Français"} supprimée.`,
        video,
      });
    } catch (error) {
      next(error);
    }
  },
};
