// eslint-disable-next-line no-unused-vars -- Express needs all four arguments
export function errorHandler(error, req, res, next) {
  const status = error.status ?? error.statusCode ?? 500;
  if (status >= 500) console.error(error);

  res.status(status).json({
    success: false,
    message: error.expose ? error.message : "Internal server error.",
  });
}
