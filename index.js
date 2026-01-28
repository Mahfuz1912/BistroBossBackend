const express = require("express");
const app = express();
require("dotenv").config();
const cors = require("cors");
const jwt = require("jsonwebtoken");
const axios = require("axios");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

app.use(cors());
app.use(express.json());

const port = process.env.PORT || 9000;

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.uf9fl2q.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    const database = client.db("BistroBossDB");
    const menuCollection = database.collection("menuCollection");
    const reviewCollection = database.collection("testimonialCollection");
    const cartCollection = database.collection("cartCollection");
    const userCollection = database.collection("userCollection");
    const paymentCollection = database.collection("paymentCollection");
    const contactMessageCollection = database.collection(
      "contactMessageCollection",
    );

    //jwt token making
    app.post("/jwt", (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: "2h" });
      res.send({ token });
    });

    //jwt verification middleware
    const verifyJWT = (req, res, next) => {
      // console.log(req.headers);

      const authorization = req.headers.authorization;
      if (!authorization) {
        return res
          .status(401)
          .send({ error: true, message: "Unauthorized access" });
      }
      const token = authorization.split(" ")[1];
      jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) {
          return res
            .status(401)
            .send({ error: true, message: "Unauthorized access" });
        }
        req.decoded = decoded;
        // console.log("token", token);
        next();
      });
    };

    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const query = { email: email };
      const user = await userCollection.findOne(query);

      const isAdmin = user?.role === "admin";

      if (!isAdmin) {
        return res
          .status(403)
          .send({ error: true, message: "forbidden access" });
      }
      next();
    };

    app.post("/contact-messages", verifyJWT, async (req, res) => {
      const { captchaToken, name, email, phone, message } = req.body;

      if (!captchaToken) {
        return res.status(400).send({ error: "Captcha token missing" });
      }

      try {
        // 1️⃣ Verify reCAPTCHA with Google
        const verifyUrl = `https://www.google.com/recaptcha/api/siteverify?secret=${process.env.GOOGLE_RECAPTCHA_SECRET_KEY}&response=${captchaToken}`;
        const response = await axios.post(verifyUrl);

        if (!response.data.success) {
          return res.status(403).send({ error: "Captcha verification failed" });
        }

        // 2️⃣ If captcha passed, save message
        const result = await contactMessageCollection.insertOne({
          name,
          email,
          phone,
          message,
          createdAt: new Date(),
        });

        res.send(result);
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: "Something went wrong" });
      }
    });

    app.get("/contact-messages", verifyJWT, verifyAdmin, async (req, res) => {
      const cursor = contactMessageCollection.find().sort({ createdAt: -1 });
      const result = await cursor.toArray();
      res.send(result);
    });

    // Menu Collection APIs
    app.post("/menu", verifyJWT, verifyAdmin, async (req, res) => {
      const newItem = req.body;
      const result = await menuCollection.insertOne(newItem);
      res.send(result);
    });
    app.get("/menu", async (req, res) => {
      const cursor = menuCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });

    app.delete("/menu/:id", verifyJWT, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await menuCollection.deleteOne(query);
      res.send(result);
    });

    // Review Collection APIs
    app.post("/reviews", async (req, res) => {
      const review = req.body;
      const result = await reviewCollection.insertOne(review);
      res.send(result);
    });
    app.get("/reviews", async (req, res) => {
      const cursor = reviewCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });
    app.get("/reviews/:email", async (req, res) => {
      const email = req.params.email;
      const query = { email: email };
      const result = await reviewCollection.find(query).toArray();
      res.send(result);
    });

    // Cart Collection APIs
    app.post("/carts", async (req, res) => {
      const item = req.body;

      // Check if item already exists in cart for this user
      const existingItem = await cartCollection.findOne({
        email: item.email,
        menuItemId: item.menuItemId,
      });

      if (existingItem) {
        return res.send({
          status: "AlreadyExists",
          message: "Item already exists in cart",
          insertedId: null,
        });
      }

      const result = await cartCollection.insertOne(item);
      res.send(result);
    });

    app.get("/carts", async (req, res) => {
      const email = req.query.email;
      const query = { email: email };
      const result = await cartCollection.find(query).toArray();
      res.send(result);
    });
    // Payment Collection APIs
    app.post("/payment-intent", async (req, res) => {
      const { price } = req.body;
      const amount = parseInt(price * 100);
      const paymentIntent = await stripe.paymentIntents.create({
        amount: amount,
        currency: "usd",
        payment_method_types: ["card"],
      });
      res.send({
        clientSecret: paymentIntent.client_secret,
      });
    });
    // Payment Collection APIs
    app.post("/payments", async (req, res) => {
      const payment = req.body;
      const result = await paymentCollection.insertOne(payment);

      const query = {
        _id: { $in: payment.cartIds.map((id) => new ObjectId(id)) },
      };
      const deleteResult = await cartCollection.deleteMany(query);

      res.send({ result, deleteResult });
    });

    // Cart Collection APIs
    app.delete("/carts/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await cartCollection.deleteOne(query);
      res.send(result);
    });

    // Update cart item quantity
    app.patch("/carts/:id", async (req, res) => {
      const id = req.params.id;
      const { quantity, basePrice } = req.body;
      const filter = { _id: new ObjectId(id) };
      const newPrice = basePrice * quantity;
      const updateDoc = {
        $set: {
          quantity: quantity,
          price: newPrice,
        },
      };
      const result = await cartCollection.updateOne(filter, updateDoc);
      res.send(result);
    });

    // User Collection APIs
    app.post("/users", async (req, res) => {
      const user = req.body;
      const query = { email: user.email };
      const existingUser = await userCollection.findOne(query);
      if (existingUser) {
        return res.send({ message: "User already exists", insertedId: null });
      }
      const result = await userCollection.insertOne(user);
      res.send(result);
    });

    // Get all users - admin only
    app.get("/users", verifyJWT, verifyAdmin, async (req, res) => {
      const cursor = userCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });

    // Check if user is admin
    app.get("/users/admin/:email", verifyJWT, async (req, res) => {
      const email = req.params.email;
      if (email !== req.decoded.email) {
        return res
          .status(403)
          .send({ error: true, message: "forbidden access" });
      }
      const query = { email: email };
      const user = await userCollection.findOne(query);
      const admin = user?.role === "admin";
      res.send({ admin });
    });

    app.patch("/users/admin/:id", verifyJWT, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const updateDoc = {
        $set: {
          role: "admin",
        },
      };
      const result = await userCollection.updateOne(filter, updateDoc);
      res.send(result);
    });

    app.delete("/users/:id", verifyJWT, async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await userCollection.deleteOne(query);
      res.send(result);
    });

    app.get("/menu/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await menuCollection.findOne(query);
      res.send(result);
    });
    app.patch("/menu/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        const item = req.body;
        const filter = { _id: new ObjectId(id) };

        const updateDoc = {
          $set: {
            name: item.name,
            category: item.category,
            price: parseFloat(item.price),
            recipe: item.recipe,
          },
        };
        if (item.image) {
          updateDoc.$set.image = item.image;
        }

        const result = await menuCollection.updateOne(filter, updateDoc);

        if (result.matchedCount === 0) {
          return res.status(404).send({ message: "Item not found" });
        }

        res.send(result);
      } catch (error) {
        res
          .status(500)
          .send({ message: "Internal Server Error", error: error.message });
      }
    });

    app.get("/payment-history", verifyJWT, async (req, res) => {
      const email = req.query.email;
      const query = { email: email };
      const result = await paymentCollection.find(query).toArray();
      res.send(result);
    });

    app.get("/manage-order", verifyJWT, verifyAdmin, async (req, res) => {
      const cursor = paymentCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });

    app.patch(
      "/update-order-status/:id",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const { status } = req.body;
        const filter = { _id: new ObjectId(id) };
        const updateDoc = {
          $set: {
            status: status,
          },
        };
        const result = await paymentCollection.updateOne(filter, updateDoc);
        res.send(result);
      },
    );

    app.get("/orders", verifyJWT, async (req, res) => {
      const result = await paymentCollection.find().toArray();
      res.send(result);
    });
    app.get("/payment-history/:id", verifyJWT, async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await paymentCollection.findOne(query);
      res.send(result);
    });

    app.get("/category-order-count", async (req, res) => {
      const result = await paymentCollection
        .aggregate([
          { $unwind: "$menuItemId" },
          {
            $addFields: {
              menuItemId: { $toObjectId: "$menuItemId" },
            },
          },
          {
            $lookup: {
              from: "menuCollection",
              localField: "menuItemId",
              foreignField: "_id",
              as: "menuItemDetails",
            },
          },
          { $unwind: "$menuItemDetails" },
          {
            $group: {
              _id: "$menuItemDetails.category",
              orderCount: { $sum: 1 },
            },
          },
          {
            $project: {
              _id: 0,
              category: "$_id",
              orderCount: 1,
            },
          },
        ])
        .toArray();
      res.send(result);
    });

    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();
    // // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!",
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Hello from BistroBoss Server......");
});

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
