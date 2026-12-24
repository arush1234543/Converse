import * as notifications from "../services/notification.service.js";

export async function list(req, res) {
  res.json({
    success: true,
    ...(await notifications.listNotifications(req.user.id)),
  });
}

export async function read(req, res) {
  res.json({
    success: true,
    ...(await notifications.readNotification(req.user.id, req.params.id)),
  });
}

export async function readAll(req, res) {
  res.json({
    success: true,
    ...(await notifications.readAllNotifications(req.user.id)),
  });
}

export async function remove(req, res) {
  res.json({
    success: true,
    ...(await notifications.deleteNotification(req.user.id, req.params.id)),
  });
}
