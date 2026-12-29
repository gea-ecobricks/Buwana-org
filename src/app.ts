import express from "express";

export const app = express();
app.disable("x-powered-by");

app.get("/", (_req, res) => {
  res.type("text/plain").send("Hello from Buwana 2.0");
});
