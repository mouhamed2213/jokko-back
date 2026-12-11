import { Router } from "express";
import { HelpVideoController } from "./help-video.controller.js";

const router = Router();

// Route publique : liste des vidéos explicatives du Centre d'aide
router.get("/", HelpVideoController.listPublic);

export default router;
