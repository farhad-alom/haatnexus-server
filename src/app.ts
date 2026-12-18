import express, { type Express, type Request, type Response } from 'express';



const app: Express = express();

app.get('/', (req: Request, res: Response) => {
    res.send('Hello HaatNexus Server !');
});

// app.listen(5000); 

export default app;