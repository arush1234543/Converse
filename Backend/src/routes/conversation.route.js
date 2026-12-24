import express from "express";
import * as controller from "../controllers/conversation.controller.js";
import { protect } from "../middlewares/auth.middleware.js";

const router = express.Router();
router.use(protect);

router.get("/", controller.list);
router.post("/direct", controller.createDirect);
router.post("/group", controller.createGroup);
router.post("/ai", controller.createAi);

router.get("/:id", controller.get);
router.patch("/:id", controller.update);
router.post("/:id/members", controller.addMembers);
router.delete("/:id/members/:userId", controller.removeMember);
router.post("/:id/admins/:userId", controller.promoteAdmin);
router.get("/:id/messages", controller.history);
router.get("/:id/pins", controller.pins);
router.post("/:id/read", controller.read);

export default router;
