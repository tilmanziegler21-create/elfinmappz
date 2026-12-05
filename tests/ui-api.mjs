const { app } = await import("../server/index.js");

app.listen(Number(process.env.PORT), "127.0.0.1");
