import { app } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);

// Local only: nginx faces the internet.
app.listen(port, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`Buwana 2.0 listening on http://127.0.0.1:${port}`);
});
