import express from "express";
import * as controller from "../controllers/ai.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { aiLimiter } from "../middlewares/rateLimit.middleware.js";

const router = express.Router();
router.use(protect, aiLimiter);

router.post("/summarize", controller.summarize);
router.post("/catch-up", controller.catchUp);
router.post("/smart-replies", controller.smartReplies);
router.post("/grammar", controller.grammar);
router.post("/rewrite", controller.rewrite);
router.post("/translate", controller.translate);
router.post("/search", controller.search);

export default router;
