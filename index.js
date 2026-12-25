const express = require("express");
const app = express();
require("dotenv").config();
const cors = require("cors");
const jwt = require("jsonwebtoken");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

// Optional Firebase Admin setup for strict ID token verification in POST /jwt
let firebaseAdmin = null;
try {
  const admin = require("firebase-admin");
  if (!admin.apps.length) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const serviceAccount = JSON.parse(
        process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
      );
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      firebaseAdmin = admin;
      console.log("Firebase Admin initialized from FIREBASE_SERVICE_ACCOUNT_KEY");
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp();
      firebaseAdmin = admin;
      console.log("Firebase Admin initialized from GOOGLE_APPLICATION_CREDENTIALS");
    }
  } else {
    firebaseAdmin = admin;
  }
} catch {
  // firebase-admin not installed; /jwt will validate email format until configured
}

const allowedOrigins = (
  process.env.CLIENT_URL ||
  "http://localhost:5173,http://localhost:5174,https://bistro-boss-frontend-ochre.vercel.app,https://bistro-boss-restaurant-34b9e.web.app"
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, "");
      if (
        allowedOrigins.includes(normalized) ||
        normalized.endsWith(".vercel.app")
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "1mb" }));

// Lazy initialization guard for Vercel Serverless cold starts
let initPromise = null;
const ensureInitialized = () => {
  if (!initPromise) {
    initPromise = run().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
};

app.use(async (req, res, next) => {
  if (req.path === "/") return next();
  try {
    await ensureInitialized();
    next();
  } catch (error) {
    console.error("Server initialization error:", error);
    res.status(500).send({ error: true, message: "Database connection failed" });
  }
});

const port = process.env.PORT || 9000;

const BASE_DOMAIN = (
  process.env.BASE_DOMAIN || "bistro-boss-restaurant-34b9e.web.app"
)
  .replace(/^https?:\/\//i, "")
  .replace(/\/+$/, "");

const isPathModeDomain = (domain) =>
  process.env.BRANCH_URL_MODE === "path" ||
  domain.endsWith(".vercel.app") ||
  domain.endsWith(".web.app") ||
  domain.endsWith(".netlify.app") ||
  domain.includes("localhost");

const makeBranchSlug = (text) =>
  String(text || "branch")
    .toLowerCase()
    .replace(/nawab'?s?\s*bistro/gi, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "main";

const formatBranchWithSubdomain = (branch) => {
  if (!branch) return null;
  const slug = branch.slug || makeBranchSlug(branch.location || branch.name);
  const protocol = BASE_DOMAIN.includes("localhost") ? "http" : "https";
  const subdomainUrl = isPathModeDomain(BASE_DOMAIN)
    ? `${protocol}://${BASE_DOMAIN}/${slug}`
    : `${protocol}://${slug}.${BASE_DOMAIN}`;
  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(
    subdomainUrl,
  )}`;
  return {
    ...branch,
    slug,
    subdomainUrl,
    qrCodeUrl,
  };
};

const isValidObjectId = (id) =>
  typeof id === "string" && ObjectId.isValid(id) && new ObjectId(id).toString() === id;

const isValidEmail = (email) =>
  typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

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
    const bookingCollection = database.collection("bookingCollection");
    const contactCollection = database.collection("contactCollection");
    const wishlistCollection = database.collection("wishlistCollection");
    const notificationCollection = database.collection("notificationCollection");
    const couponCollection = database.collection("couponCollection");
    const branchCollection = database.collection("branchCollection");

    // Seed default main branch once if empty
    const branchCount = await branchCollection.estimatedDocumentCount();
    let defaultMainBranch = await branchCollection.findOne({ isDefault: true });
    if (branchCount === 0) {
      const seeded = await branchCollection.insertOne({
        name: "Nawab's Bistro — Main Branch",
        location: "Dhaka",
        slug: "main",
        address: "123 Bistro Avenue, Downtown, Dhaka 1205",
        phone: "+88 01923-456789",
        ownerEmail: "main@nawabsbistro.com",
        commissionRate: 10,
        status: "approved",
        isDefault: true,
        createdAt: new Date(),
      });
      defaultMainBranch = {
        _id: seeded.insertedId,
        name: "Nawab's Bistro — Main Branch",
      };
    }

    // Seed default coupons once if collection is empty
    const couponCount = await couponCollection.estimatedDocumentCount();
    if (couponCount === 0) {
      await couponCollection.insertMany([
        {
          code: "BISTRO10",
          type: "percent",
          value: 10,
          label: "10% off your order",
          active: true,
          expiresAt: null,
          createdAt: new Date(),
        },
        {
          code: "WELCOME20",
          type: "percent",
          value: 20,
          label: "20% off your order",
          active: true,
          expiresAt: null,
          createdAt: new Date(),
        },
        {
          code: "SAVE100",
          type: "fixed",
          value: 100,
          label: "৳100 off your order",
          active: true,
          expiresAt: null,
          createdAt: new Date(),
        },
      ]);
    }

    // In-memory Server-Sent Events (SSE) client registry for real-time notifications
    const sseClients = new Set();

    const sendSseEvent = (clientRes, eventName, data) => {
      try {
        clientRes.write(`event: ${eventName}\n`);
        clientRes.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch {
        // Ignore broken pipe; cleanup happens on req 'close'
      }
    };

    const createNotification = async ({
      recipient = null,
      targetRole = null,
      targetBranchId = null,
      title,
      message,
      type = "info",
      link = null,
    }) => {
      try {
        const doc = {
          recipient: recipient ? recipient.toLowerCase() : null,
          targetRole: targetRole || null,
          targetBranchId: targetBranchId || null,
          title,
          message,
          type,
          link,
          read: false,
          createdAt: new Date(),
        };
        const result = await notificationCollection.insertOne(doc);
        const payload = { ...doc, _id: result.insertedId };

        for (const client of sseClients) {
          const matchesUser =
            payload.recipient && client.email === payload.recipient;
          const matchesAdmin =
            payload.targetRole === "admin" &&
            client.isAdmin &&
            (!payload.targetBranchId ||
              client.branchId === payload.targetBranchId);
          if (matchesUser || matchesAdmin) {
            sendSseEvent(client.res, "notification", payload);
          }
        }
      } catch (error) {
        console.error("createNotification error:", error.message);
      }
    };

    const computeDiscount = async (subtotal, code) => {
      if (!code || subtotal <= 0) {
        return { couponCode: null, discount: 0, label: null };
      }
      const normalized = String(code).trim().toUpperCase();
      const coupon = await couponCollection.findOne({ code: normalized });
      if (!coupon || !coupon.active) {
        return { couponCode: null, discount: 0, label: null };
      }
      if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
        return { couponCode: null, discount: 0, label: null };
      }
      const rawDiscount =
        coupon.type === "percent"
          ? (subtotal * parseFloat(coupon.value || 0)) / 100
          : parseFloat(coupon.value || 0);
      const discount = parseFloat(Math.min(rawDiscount, subtotal).toFixed(2));
      return {
        couponCode: normalized,
        discount,
        label:
          coupon.label ||
          (coupon.type === "percent"
            ? `${coupon.value}% off your order`
            : `৳${coupon.value} off your order`),
      };
    };

    const computeDeliveryFee = (subtotalAfterDiscount) => {
      if (subtotalAfterDiscount <= 0) return 0;
      return subtotalAfterDiscount >= 1000 ? 0 : 60;
    };

    // Helper: check user role
    const getUserRoleInfo = async (email) => {
      if (!email) return { role: "user", isAdmin: false, isSuperAdmin: false, branchId: null };
      const user = await userCollection.findOne({ email: email.toLowerCase() });
      const role = user?.role || "user";
      return {
        role,
        isAdmin: role === "admin",
        isSuperAdmin: role === "superadmin",
        branchId: user?.branchId || null,
      };
    };

    const isUserAdmin = async (email) => {
      const info = await getUserRoleInfo(email);
      return info.isAdmin || info.isSuperAdmin;
    };

    const resolveAdminBranch = async (email) => {
      const info = await getUserRoleInfo(email);
      let branch = null;
      if (info.branchId && isValidObjectId(info.branchId)) {
        branch = await branchCollection.findOne({
          _id: new ObjectId(info.branchId),
        });
      }
      if (!branch && email) {
        branch = await branchCollection.findOne({
          ownerEmail: email.toLowerCase(),
        });
      }
      if (!branch) {
        branch = await branchCollection.findOne({ isDefault: true });
      }
      return branch;
    };

    // JWT token creation
    // Verifies Firebase ID token when firebase-admin + service account are configured.
    app.post("/jwt", async (req, res) => {
      try {
        let email = req.body?.email?.trim().toLowerCase();

        if (firebaseAdmin) {
          const idToken = req.body?.idToken;
          if (!idToken || typeof idToken !== "string") {
            return res
              .status(401)
              .send({ error: true, message: "Firebase ID token is required" });
          }
          const decodedToken = await firebaseAdmin.auth().verifyIdToken(idToken);
          email = decodedToken.email?.trim().toLowerCase();
        }

        if (!isValidEmail(email)) {
          return res
            .status(400)
            .send({ error: true, message: "Valid email is required" });
        }

        const token = jwt.sign({ email }, process.env.JWT_SECRET, {
          expiresIn: "1d",
        });
        res.send({ token });
      } catch (error) {
        console.error("POST /jwt verification error:", error.message);
        return res
          .status(401)
          .send({ error: true, message: "Invalid authentication token" });
      }
    });

    // JWT verification middleware
    const verifyJWT = (req, res, next) => {
      const authorization = req.headers.authorization;
      if (!authorization || !authorization.startsWith("Bearer ")) {
        return res
          .status(401)
          .send({ error: true, message: "Unauthorized access" });
      }
      const token = authorization.split(" ")[1];
      if (!token) {
        return res
          .status(401)
          .send({ error: true, message: "Unauthorized access" });
      }
      jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) {
          return res
            .status(401)
            .send({ error: true, message: "Unauthorized access" });
        }
        req.decoded = decoded;
        next();
      });
    };

    const verifyAdmin = async (req, res, next) => {
      try {
        const email = req.decoded?.email;
        const isAdmin = await isUserAdmin(email);

        if (!isAdmin) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        next();
      } catch (error) {
        console.error("verifyAdmin error:", error);
        return res
          .status(500)
          .send({ error: true, message: "Internal Server Error" });
      }
    };

    const verifySuperAdmin = async (req, res, next) => {
      try {
        const info = await getUserRoleInfo(req.decoded?.email);
        if (!info.isSuperAdmin) {
          return res
            .status(403)
            .send({ error: true, message: "Super Admin access required" });
        }
        next();
      } catch (error) {
        console.error("verifySuperAdmin error:", error);
        return res
          .status(500)
          .send({ error: true, message: "Internal Server Error" });
      }
    };

    const verifyNonAdmin = async (req, res, next) => {
      try {
        const email = req.decoded?.email;
        const isAdmin = await isUserAdmin(email);
        if (isAdmin) {
          return res.status(403).send({
            error: true,
            message: "Admin accounts cannot place orders or perform customer actions",
          });
        }
        next();
      } catch (error) {
        console.error("verifyNonAdmin error:", error);
        return res
          .status(500)
          .send({ error: true, message: "Internal Server Error" });
      }
    };

    // Menu routes
    app.get("/menu", async (req, res) => {
      try {
        const result = await menuCollection.find().toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /menu error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch menu" });
      }
    });

    app.get("/menu/:id", async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid item ID" });
        }
        const result = await menuCollection.findOne({ _id: new ObjectId(id) });
        if (!result) {
          return res.status(404).send({ error: true, message: "Item not found" });
        }
        res.send(result);
      } catch (error) {
        console.error("GET /menu/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch item" });
      }
    });

    app.post("/menu", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const { name, category, price, recipe, image } = req.body || {};
        const parsedPrice = parseFloat(price);
        if (!name || !category || !recipe || Number.isNaN(parsedPrice) || parsedPrice < 0) {
          return res.status(400).send({
            error: true,
            message: "Valid name, category, price, and recipe are required",
          });
        }
        const newItem = {
          name: String(name).trim(),
          category: String(category).trim().toLowerCase(),
          price: parsedPrice,
          recipe: String(recipe).trim(),
          image: image ? String(image).trim() : "",
          available: true,
        };
        const result = await menuCollection.insertOne(newItem);
        res.send(result);
      } catch (error) {
        console.error("POST /menu error:", error);
        res.status(500).send({ error: true, message: "Failed to add menu item" });
      }
    });

    app.patch("/menu/:id/availability", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid item ID" });
        }
        const available = Boolean(req.body?.available);
        const roleInfo = await getUserRoleInfo(req.decoded.email);

        // Resolve branch admin's branch ID
        let branchId = roleInfo.branchId;
        if (!branchId) {
          const ownBranch =
            (await branchCollection.findOne({
              ownerEmail: req.decoded.email.toLowerCase(),
            })) || (await branchCollection.findOne({ isDefault: true }));
          branchId = ownBranch?._id?.toString() || null;
        }

        const updateQuery = branchId
          ? available
            ? { $pull: { outOfStockBranches: branchId } }
            : { $addToSet: { outOfStockBranches: branchId } }
          : { $set: { available } };

        const result = await menuCollection.updateOne(
          { _id: new ObjectId(id) },
          updateQuery,
        );
        if (result.matchedCount === 0) {
          return res.status(404).send({ error: true, message: "Item not found" });
        }
        res.send({ ...result, branchId, available });
      } catch (error) {
        console.error("PATCH /menu/:id/availability error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to update item availability" });
      }
    });

    app.patch("/menu/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid item ID" });
        }
        const { name, category, price, recipe, image } = req.body || {};
        const parsedPrice = parseFloat(price);
        if (!name || !category || !recipe || Number.isNaN(parsedPrice) || parsedPrice < 0) {
          return res.status(400).send({
            error: true,
            message: "Valid name, category, price, and recipe are required",
          });
        }
        const filter = { _id: new ObjectId(id) };
        const updateDoc = {
          $set: {
            name: String(name).trim(),
            category: String(category).trim().toLowerCase(),
            price: parsedPrice,
            recipe: String(recipe).trim(),
          },
        };
        if (image) {
          updateDoc.$set.image = String(image).trim();
        }

        const result = await menuCollection.updateOne(filter, updateDoc);

        if (result.matchedCount === 0) {
          return res.status(404).send({ message: "Item not found" });
        }

        res.send(result);
      } catch (error) {
        console.error("Update Error:", error);
        res
          .status(500)
          .send({ message: "Internal Server Error", error: error.message });
      }
    });

    app.delete("/menu/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid item ID" });
        }
        const result = await menuCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch (error) {
        console.error("DELETE /menu/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to delete item" });
      }
    });

    // Reviews routes
    app.get("/reviews", async (req, res) => {
      try {
        const result = await reviewCollection.find().toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /reviews error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch reviews" });
      }
    });

    app.post("/reviews", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const { name, recipe, details, rating } = req.body || {};
        const numericRating = parseFloat(rating);
        if (
          !details ||
          String(details).trim().length < 5 ||
          Number.isNaN(numericRating) ||
          numericRating < 1 ||
          numericRating > 5
        ) {
          return res.status(400).send({
            error: true,
            message: "Rating (1-5) and review details (min 5 chars) are required",
          });
        }
        const reviewDoc = {
          email,
          name: name ? String(name).trim() : email.split("@")[0],
          recipe: recipe ? String(recipe).trim() : "",
          details: String(details).trim(),
          rating: numericRating,
          createdAt: new Date(),
        };
        const result = await reviewCollection.insertOne(reviewDoc);
        res.send(result);
      } catch (error) {
        console.error("POST /reviews error:", error);
        res.status(500).send({ error: true, message: "Failed to submit review" });
      }
    });

    // Real-time Notifications (SSE + REST)
    app.get("/notifications/stream", async (req, res) => {
      try {
        const token = req.query.token;
        if (!token) {
          return res.status(401).send({ error: true, message: "Token required" });
        }
        let decoded;
        try {
          decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch {
          return res.status(401).send({ error: true, message: "Invalid token" });
        }
        const email = decoded.email?.toLowerCase();
        const isAdmin = await isUserAdmin(email);
        const adminBranch = isAdmin ? await resolveAdminBranch(email) : null;

        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders?.();

        const clientEntry = {
          res,
          email,
          isAdmin,
          branchId: adminBranch?._id?.toString() || null,
        };
        sseClients.add(clientEntry);
        sendSseEvent(res, "connected", { ok: true, email });

        const heartbeat = setInterval(() => {
          sendSseEvent(res, "ping", { ts: Date.now() });
        }, 25000);

        req.on("close", () => {
          clearInterval(heartbeat);
          sseClients.delete(clientEntry);
        });
      } catch (error) {
        console.error("SSE stream error:", error);
        if (!res.headersSent) {
          res.status(500).send({ error: true, message: "Stream failed" });
        }
      }
    });

    app.get("/notifications", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const isAdmin = await isUserAdmin(email);
        const adminBranch = isAdmin ? await resolveAdminBranch(email) : null;
        const adminBranchId = adminBranch?._id?.toString() || null;

        const query = isAdmin
          ? {
              $or: [
                { recipient: email },
                { targetRole: "admin", targetBranchId: null },
                ...(adminBranchId
                  ? [{ targetRole: "admin", targetBranchId: adminBranchId }]
                  : []),
              ],
            }
          : { recipient: email };

        const notifications = await notificationCollection
          .find(query)
          .sort({ createdAt: -1 })
          .limit(30)
          .toArray();
        const unreadCount = await notificationCollection.countDocuments({
          ...query,
          read: false,
        });

        res.send({ notifications, unreadCount });
      } catch (error) {
        console.error("GET /notifications error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch notifications" });
      }
    });

    app.patch("/notifications/read-all", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const isAdmin = await isUserAdmin(email);
        const query = isAdmin
          ? { $or: [{ recipient: email }, { targetRole: "admin" }], read: false }
          : { recipient: email, read: false };

        const result = await notificationCollection.updateMany(query, {
          $set: { read: true },
        });
        res.send(result);
      } catch (error) {
        console.error("PATCH /notifications/read-all error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to mark notifications read" });
      }
    });

    app.patch("/notifications/:id/read", verifyJWT, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid notification ID" });
        }
        const email = req.decoded.email.toLowerCase();
        const isAdmin = await isUserAdmin(email);
        const doc = await notificationCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!doc) {
          return res
            .status(404)
            .send({ error: true, message: "Notification not found" });
        }
        const allowed =
          doc.recipient === email || (doc.targetRole === "admin" && isAdmin);
        if (!allowed) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const result = await notificationCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { read: true } },
        );
        res.send(result);
      } catch (error) {
        console.error("PATCH /notifications/:id/read error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to update notification" });
      }
    });

    // Contact messages routes
    app.post("/contacts", async (req, res) => {
      try {
        const { name, email, phone, message } = req.body || {};
        if (!name || !isValidEmail(email) || !message) {
          return res.status(400).send({
            error: true,
            message: "Valid name, email, and message are required",
          });
        }
        const contactDoc = {
          name: String(name).trim(),
          email: String(email).trim().toLowerCase(),
          phone: phone ? String(phone).trim() : "",
          message: String(message).trim(),
          createdAt: new Date(),
        };
        const result = await contactCollection.insertOne(contactDoc);
        await createNotification({
          targetRole: "admin",
          title: "New Contact Message",
          message: `${contactDoc.name} sent a message.`,
          type: "info",
          link: "/dashboard/contact-messages",
        });
        res.send(result);
      } catch (error) {
        console.error("POST /contacts error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to submit message" });
      }
    });

    app.get("/contacts", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const result = await contactCollection
          .find()
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /contacts error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch contact messages" });
      }
    });

    app.delete("/contacts/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid message ID" });
        }
        const result = await contactCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send(result);
      } catch (error) {
        console.error("DELETE /contacts/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to delete message" });
      }
    });

    // Wishlist routes (protected)
    app.get("/wishlist", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const result = await wishlistCollection
          .find({ email })
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /wishlist error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch wishlist" });
      }
    });

    app.post("/wishlist", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const { menuItemId } = req.body || {};
        if (!isValidObjectId(menuItemId)) {
          return res
            .status(400)
            .send({ error: true, message: "Valid menuItemId is required" });
        }
        const existing = await wishlistCollection.findOne({ email, menuItemId });
        if (existing) {
          return res.send({ message: "Already in wishlist", insertedId: null });
        }
        const menuItem = await menuCollection.findOne({
          _id: new ObjectId(menuItemId),
        });
        if (!menuItem) {
          return res
            .status(404)
            .send({ error: true, message: "Menu item not found" });
        }
        const requestedBranchId =
          req.body?.branchId || defaultMainBranch?._id?.toString() || null;
        if (
          menuItem.available === false ||
          (requestedBranchId &&
            Array.isArray(menuItem.outOfStockBranches) &&
            menuItem.outOfStockBranches.includes(requestedBranchId))
        ) {
          return res.status(400).send({
            error: true,
            message: "This item is currently sold out at this branch",
          });
        }
        const doc = {
          email,
          menuItemId: menuItem._id.toString(),
          name: menuItem.name,
          image: menuItem.image,
          price: parseFloat(menuItem.price),
          category: menuItem.category,
          recipe: menuItem.recipe,
          createdAt: new Date(),
        };
        const result = await wishlistCollection.insertOne(doc);
        res.send(result);
      } catch (error) {
        console.error("POST /wishlist error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to add to wishlist" });
      }
    });

    app.delete("/wishlist/:menuItemId", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const menuItemId = req.params.menuItemId;
        const result = await wishlistCollection.deleteOne({ email, menuItemId });
        res.send(result);
      } catch (error) {
        console.error("DELETE /wishlist/:menuItemId error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to remove from wishlist" });
      }
    });

    // Bookings / Reservations routes
    app.post("/bookings", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const { name, phone, date, time, guests, notes, branchId } =
          req.body || {};
        const guestCount = parseInt(guests, 10);
        if (
          !name ||
          !phone ||
          !date ||
          !time ||
          Number.isNaN(guestCount) ||
          guestCount < 1 ||
          guestCount > 20
        ) {
          return res.status(400).send({
            error: true,
            message:
              "Name, phone, date, time, and valid guests (1-20) are required",
          });
        }

        let targetBranch = null;
        if (branchId && isValidObjectId(branchId)) {
          targetBranch = await branchCollection.findOne({
            _id: new ObjectId(branchId),
          });
        }
        if (!targetBranch) {
          targetBranch = await branchCollection.findOne({ isDefault: true });
        }
        const resolvedBranchId = targetBranch?._id?.toString() || null;
        const resolvedBranchName = targetBranch?.name || "Main Branch";

        if (targetBranch && targetBranch.isOpen === false) {
          return res.status(400).send({
            error: true,
            message: `${resolvedBranchName} is currently closed for orders`,
          });
        }

        const bookingDoc = {
          email,
          name: String(name).trim(),
          phone: String(phone).trim(),
          date: String(date).trim(),
          time: String(time).trim(),
          guests: guestCount,
          notes: notes ? String(notes).trim() : "",
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          status: "pending",
          createdAt: new Date(),
        };
        const result = await bookingCollection.insertOne(bookingDoc);
        await createNotification({
          targetRole: "admin",
          targetBranchId: resolvedBranchId,
          title: "New Table Reservation",
          message: `${bookingDoc.name} booked for ${bookingDoc.guests} on ${bookingDoc.date} at ${bookingDoc.time} (${resolvedBranchName}).`,
          type: "booking",
          link: "/dashboard/manage-bookings",
        });
        res.send(result);
      } catch (error) {
        console.error("POST /bookings error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to create reservation" });
      }
    });

    app.get("/bookings", verifyJWT, async (req, res) => {
      try {
        const isAdmin = await isUserAdmin(req.decoded.email);
        let query = { email: req.decoded.email.toLowerCase() };
        if (isAdmin && req.query.all === "true") {
          const branch = await resolveAdminBranch(req.decoded.email);
          const bid = branch?._id?.toString();
          query = branch?.isDefault
            ? { $or: [{ branchId: bid }, { branchId: { $exists: false } }, { branchId: null }] }
            : { branchId: bid };
        }
        const result = await bookingCollection
          .find(query)
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /bookings error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch reservations" });
      }
    });

    app.patch("/bookings/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid booking ID" });
        }
        const status = req.body?.status;
        if (!["pending", "confirmed", "cancelled"].includes(status)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid booking status" });
        }
        const bookingDoc = await bookingCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!bookingDoc) {
          return res
            .status(404)
            .send({ error: true, message: "Booking not found" });
        }
        if (
          bookingDoc.status === "confirmed" ||
          bookingDoc.status === "cancelled"
        ) {
          return res.status(400).send({
            error: true,
            message: `${bookingDoc.status} booking status cannot be changed`,
          });
        }
        const result = await bookingCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } },
        );
        await createNotification({
          recipient: bookingDoc.email,
          title: `Reservation ${status.charAt(0).toUpperCase() + status.slice(1)}`,
          message: `Your table booking for ${bookingDoc.date} at ${bookingDoc.time} is now ${status}.`,
          type: status === "confirmed" ? "success" : "warning",
          link: "/dashboard/my-booking",
        });
        res.send(result);
      } catch (error) {
        console.error("PATCH /bookings/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to update booking" });
      }
    });

    app.delete("/bookings/:id", verifyJWT, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid booking ID" });
        }
        const booking = await bookingCollection.findOne({ _id: new ObjectId(id) });
        if (!booking) {
          return res
            .status(404)
            .send({ error: true, message: "Booking not found" });
        }
        const isAdmin = await isUserAdmin(req.decoded.email);
        if (
          booking.email?.toLowerCase() !== req.decoded.email.toLowerCase() &&
          !isAdmin
        ) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const result = await bookingCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send(result);
      } catch (error) {
        console.error("DELETE /bookings/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to delete booking" });
      }
    });

    // Cart routes (protected) with quantity + single-branch guard
    app.post("/carts", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const { menuItemId, quantity = 1, branchId, replaceCart = false } =
          req.body || {};
        const qty = Math.max(1, Math.min(20, parseInt(quantity, 10) || 1));
        if (!isValidObjectId(menuItemId)) {
          return res
            .status(400)
            .send({ error: true, message: "Valid menuItemId is required" });
        }

        // Resolve target branch (defaults to main branch)
        let targetBranch = null;
        if (branchId && isValidObjectId(branchId)) {
          targetBranch = await branchCollection.findOne({
            _id: new ObjectId(branchId),
          });
        }
        if (!targetBranch) {
          targetBranch = await branchCollection.findOne({ isDefault: true });
        }
        const resolvedBranchId = targetBranch?._id?.toString() || null;
        const resolvedBranchName = targetBranch?.name || "Main Branch";

        if (targetBranch && targetBranch.isOpen === false) {
          return res.status(400).send({
            error: true,
            message: `${resolvedBranchName} is currently closed for orders`,
          });
        }

        // Look up authoritative item details from menuCollection
        const menuItem = await menuCollection.findOne({
          _id: new ObjectId(menuItemId),
        });
        if (!menuItem) {
          return res
            .status(404)
            .send({ error: true, message: "Menu item not found" });
        }
        if (
          menuItem.available === false ||
          (resolvedBranchId &&
            Array.isArray(menuItem.outOfStockBranches) &&
            menuItem.outOfStockBranches.includes(resolvedBranchId))
        ) {
          return res.status(400).send({
            error: true,
            message: `This item is currently sold out at ${resolvedBranchName}`,
          });
        }

        // Single-branch cart policy guard
        const otherBranchItem = await cartCollection.findOne({
          email,
          branchId: { $exists: true, $ne: null },
        });
        if (
          otherBranchItem &&
          resolvedBranchId &&
          otherBranchItem.branchId !== resolvedBranchId
        ) {
          if (!replaceCart) {
            return res.status(409).send({
              error: true,
              code: "BRANCH_MISMATCH",
              currentBranchName: otherBranchItem.branchName || "another branch",
              requestedBranchName: resolvedBranchName,
              message: `Your cart has items from ${
                otherBranchItem.branchName || "another branch"
              }. Switch to ${resolvedBranchName} and clear cart?`,
            });
          }
          await cartCollection.deleteMany({ email });
        }

        const existingCartItem = await cartCollection.findOne({
          email,
          menuItemId: menuItem._id.toString(),
        });

        if (existingCartItem) {
          const newQty = Math.min(20, (existingCartItem.quantity || 1) + qty);
          const updateResult = await cartCollection.updateOne(
            { _id: existingCartItem._id },
            {
              $set: {
                quantity: newQty,
                price: parseFloat(menuItem.price),
                branchId: resolvedBranchId,
                branchName: resolvedBranchName,
              },
            },
          );
          return res.send({
            ...updateResult,
            insertedId: existingCartItem._id,
            updated: true,
            quantity: newQty,
          });
        }

        const cartItem = {
          menuItemId: menuItem._id.toString(),
          name: menuItem.name,
          image: menuItem.image,
          price: parseFloat(menuItem.price),
          quantity: qty,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          email,
        };
        const result = await cartCollection.insertOne(cartItem);
        res.send(result);
      } catch (error) {
        console.error("POST /carts error:", error);
        res.status(500).send({ error: true, message: "Failed to add to cart" });
      }
    });

    app.patch("/carts/:id", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid cart ID" });
        }
        const qty = parseInt(req.body?.quantity, 10);
        if (Number.isNaN(qty) || qty < 1 || qty > 20) {
          return res
            .status(400)
            .send({ error: true, message: "Quantity must be between 1 and 20" });
        }
        const cartItem = await cartCollection.findOne({ _id: new ObjectId(id) });
        if (!cartItem) {
          return res.status(404).send({ error: true, message: "Cart item not found" });
        }
        if (cartItem.email?.toLowerCase() !== req.decoded.email.toLowerCase()) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const result = await cartCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { quantity: qty } },
        );
        res.send(result);
      } catch (error) {
        console.error("PATCH /carts/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to update quantity" });
      }
    });

    app.get("/carts", verifyJWT, async (req, res) => {
      try {
        const email = (req.query.email || req.decoded.email).trim().toLowerCase();
        if (email !== req.decoded.email.toLowerCase()) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const result = await cartCollection.find({ email }).toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /carts error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch cart" });
      }
    });

    app.delete("/carts/:id", verifyJWT, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid cart ID" });
        }
        const cartItem = await cartCollection.findOne({ _id: new ObjectId(id) });
        if (!cartItem) {
          return res.status(404).send({ error: true, message: "Cart item not found" });
        }
        if (cartItem.email?.toLowerCase() !== req.decoded.email.toLowerCase()) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const result = await cartCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch (error) {
        console.error("DELETE /carts/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to delete cart item" });
      }
    });

    // Helper: compute authoritative cart total (with quantities, coupon, and delivery)
    const calculateServerCartTotal = async (email, couponCodeInput = null) => {
      const userCart = await cartCollection.find({ email }).toArray();
      if (userCart.length === 0) {
        return {
          userCart: [],
          subtotal: 0,
          couponCode: null,
          discount: 0,
          deliveryFee: 0,
          totalPrice: 0,
          amountInCents: 0,
        };
      }
      const menuIds = userCart
        .map((c) => c.menuItemId)
        .filter((id) => isValidObjectId(id))
        .map((id) => new ObjectId(id));
      const menuItems = await menuCollection
        .find({ _id: { $in: menuIds } })
        .toArray();
      const priceMap = new Map(
        menuItems.map((m) => [m._id.toString(), parseFloat(m.price)]),
      );

      let subtotal = 0;
      for (const item of userCart) {
        const authoritativePrice = priceMap.has(item.menuItemId)
          ? priceMap.get(item.menuItemId)
          : parseFloat(item.price || 0);
        const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
        subtotal += authoritativePrice * qty;
      }
      subtotal = parseFloat(subtotal.toFixed(2));
      const { couponCode, discount } = await computeDiscount(
        subtotal,
        couponCodeInput,
      );
      const afterDiscount = Math.max(0, subtotal - discount);
      const deliveryFee = computeDeliveryFee(afterDiscount);
      const totalPrice = parseFloat((afterDiscount + deliveryFee).toFixed(2));
      const amountInCents = Math.round(totalPrice * 100);
      return {
        userCart,
        subtotal,
        couponCode,
        discount,
        deliveryFee,
        totalPrice,
        amountInCents,
      };
    };

    // Coupon Management routes (Admin) + Validation
    app.get("/coupons", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const result = await couponCollection
          .find()
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /coupons error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch coupons" });
      }
    });

    app.post("/coupons", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const code = String(req.body?.code || "")
          .trim()
          .toUpperCase()
          .replace(/\s+/g, "");
        const type = req.body?.type === "fixed" ? "fixed" : "percent";
        const value = parseFloat(req.body?.value);
        const expiresAt = req.body?.expiresAt ? new Date(req.body.expiresAt) : null;

        if (!code || code.length < 3 || Number.isNaN(value) || value <= 0) {
          return res.status(400).send({
            error: true,
            message: "Valid coupon code (min 3 chars) and positive value are required",
          });
        }
        if (type === "percent" && value > 90) {
          return res
            .status(400)
            .send({ error: true, message: "Percentage discount cannot exceed 90%" });
        }
        const existing = await couponCollection.findOne({ code });
        if (existing) {
          return res
            .status(409)
            .send({ error: true, message: "Coupon code already exists" });
        }

        const label =
          req.body?.label?.trim() ||
          (type === "percent"
            ? `${value}% off your order`
            : `৳${value} off your order`);

        const doc = {
          code,
          type,
          value,
          label,
          active: true,
          expiresAt:
            expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
          createdAt: new Date(),
        };
        const result = await couponCollection.insertOne(doc);
        res.send(result);
      } catch (error) {
        console.error("POST /coupons error:", error);
        res.status(500).send({ error: true, message: "Failed to create coupon" });
      }
    });

    app.patch("/coupons/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid coupon ID" });
        }
        const active = Boolean(req.body?.active);
        const result = await couponCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { active } },
        );
        if (result.matchedCount === 0) {
          return res.status(404).send({ error: true, message: "Coupon not found" });
        }
        res.send(result);
      } catch (error) {
        console.error("PATCH /coupons/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to update coupon" });
      }
    });

    app.delete("/coupons/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid coupon ID" });
        }
        const result = await couponCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch (error) {
        console.error("DELETE /coupons/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to delete coupon" });
      }
    });

    // Coupon validation route
    app.post("/validate-coupon", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const code = String(req.body?.code || "").trim().toUpperCase();
        const coupon = await couponCollection.findOne({ code });
        if (!coupon || !coupon.active) {
          return res
            .status(404)
            .send({ error: true, message: "Invalid or inactive promo code" });
        }
        if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
          return res
            .status(400)
            .send({ error: true, message: "This promo code has expired" });
        }
        const summary = await calculateServerCartTotal(email, code);
        res.send({
          valid: true,
          code,
          label:
            coupon.label ||
            (coupon.type === "percent"
              ? `${coupon.value}% off your order`
              : `৳${coupon.value} off your order`),
          ...summary,
          userCart: undefined,
        });
      } catch (error) {
        console.error("POST /validate-coupon error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to validate coupon" });
      }
    });

    // Payment routes (protected)
    app.post("/payment-intent", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const couponCode = req.body?.couponCode || null;
        const {
          subtotal,
          discount,
          deliveryFee,
          totalPrice,
          amountInCents,
          couponCode: appliedCoupon,
        } = await calculateServerCartTotal(email, couponCode);
        if (amountInCents < 6000) {
          return res.status(400).send({
            error: true,
            message: "Cart total must be at least ৳60 to process payment",
          });
        }
        const paymentIntent = await stripe.paymentIntents.create({
          amount: amountInCents,
          currency: "bdt",
          payment_method_types: ["card"],
          metadata: {
            email,
            couponCode: appliedCoupon || "",
          },
        });
        res.send({
          clientSecret: paymentIntent.client_secret,
          subtotal,
          discount,
          deliveryFee,
          totalPrice,
          couponCode: appliedCoupon,
        });
      } catch (error) {
        console.error("POST /payment-intent error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to create payment intent" });
      }
    });

    app.post("/payments", verifyJWT, verifyNonAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const { transactionId } = req.body || {};
        if (!transactionId || typeof transactionId !== "string") {
          return res
            .status(400)
            .send({ error: true, message: "Valid transactionId is required" });
        }

        // Prevent duplicate payment recording
        const existingPayment = await paymentCollection.findOne({ transactionId });
        if (existingPayment) {
          return res
            .status(409)
            .send({ error: true, message: "Payment already recorded" });
        }

        // Verify payment with Stripe directly
        const paymentIntent = await stripe.paymentIntents.retrieve(transactionId);
        if (paymentIntent.status !== "succeeded") {
          return res.status(400).send({
            error: true,
            message: "Payment has not succeeded",
          });
        }
        if (
          paymentIntent.metadata?.email &&
          paymentIntent.metadata.email.toLowerCase() !== email
        ) {
          return res
            .status(403)
            .send({ error: true, message: "Payment does not belong to this user" });
        }

        const appliedCoupon = paymentIntent.metadata?.couponCode || null;
        const { userCart, subtotal, discount, deliveryFee } =
          await calculateServerCartTotal(email, appliedCoupon);

        const orderBranchId =
          userCart[0]?.branchId || defaultMainBranch?._id?.toString() || null;
        const orderBranchName =
          userCart[0]?.branchName ||
          defaultMainBranch?.name ||
          "Nawab's Bistro — Main Branch";

        const paymentDoc = {
          email,
          transactionId: paymentIntent.id,
          branchId: orderBranchId,
          branchName: orderBranchName,
          subtotal,
          discount,
          deliveryFee,
          couponCode: appliedCoupon,
          price: parseFloat((paymentIntent.amount_received / 100).toFixed(2)),
          date: new Date(),
          status: "pending",
          cartIds: userCart.map((item) => item._id.toString()),
          menuItemId: userCart.map((item) => item.menuItemId),
          items: userCart.map((item) => ({
            menuItemId: item.menuItemId,
            name: item.name,
            price: parseFloat(item.price || 0),
            quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
          })),
        };

        const result = await paymentCollection.insertOne(paymentDoc);
        const deleteResult = await cartCollection.deleteMany({
          _id: { $in: userCart.map((item) => item._id) },
          email,
        });

        await Promise.all([
          createNotification({
            targetRole: "admin",
            targetBranchId: orderBranchId,
            title: "New Order Received!",
            message: `${email} placed an order worth ৳${paymentDoc.price.toFixed(2)} (${orderBranchName}).`,
            type: "order",
            link: "/dashboard/manage-orders",
          }),
          createNotification({
            recipient: email,
            title: "Order Confirmed!",
            message: `Your payment of ৳${paymentDoc.price.toFixed(2)} for ${orderBranchName} succeeded.`,
            type: "success",
            link: `/dashboard/payment-history/${result.insertedId}`,
          }),
        ]);

        res.send({ result, deleteResult });
      } catch (error) {
        console.error("POST /payments error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to record payment" });
      }
    });

    // Branch Admin: Counter Cash Order (POS)
    app.post("/orders/cash", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const adminEmail = req.decoded.email.toLowerCase();
        const branch = await resolveAdminBranch(adminEmail);
        const branchId = branch?._id?.toString() || null;
        const branchName = branch?.name || "Nawab's Bistro — Main Branch";

        if (branch && branch.isOpen === false) {
          return res.status(400).send({
            error: true,
            message: `${branchName} is currently closed. Re-open the branch to take counter orders.`,
          });
        }

        const {
          customerName,
          customerPhone,
          orderType = "dine-in",
          tableNumber = "",
          notes = "",
          items = [],
          couponCode = null,
          cashReceived,
        } = req.body || {};

        if (!customerName || !customerPhone) {
          return res.status(400).send({
            error: true,
            message: "Customer name and phone number are required",
          });
        }
        if (!Array.isArray(items) || items.length === 0) {
          return res.status(400).send({
            error: true,
            message: "Please add at least one menu item to the order",
          });
        }

        // Look up authoritative item prices & verify branch stock
        const menuIds = items
          .map((i) => i.menuItemId)
          .filter((id) => isValidObjectId(id))
          .map((id) => new ObjectId(id));

        if (menuIds.length === 0) {
          return res.status(400).send({
            error: true,
            message: "Valid menu items are required",
          });
        }

        const menuDocs = await menuCollection
          .find({ _id: { $in: menuIds } })
          .toArray();
        const menuMap = new Map(menuDocs.map((m) => [m._id.toString(), m]));

        const verifiedItems = [];
        let subtotal = 0;

        for (const reqItem of items) {
          const doc = menuMap.get(reqItem.menuItemId);
          if (!doc) continue;
          const isSoldOut =
            doc.available === false ||
            (branchId &&
              Array.isArray(doc.outOfStockBranches) &&
              doc.outOfStockBranches.includes(branchId));
          if (isSoldOut) {
            return res.status(400).send({
              error: true,
              message: `"${doc.name}" is currently sold out at ${branchName}`,
            });
          }
          const qty = Math.max(1, Math.min(50, parseInt(reqItem.quantity, 10) || 1));
          const unitPrice = parseFloat(doc.price || 0);
          subtotal += unitPrice * qty;
          verifiedItems.push({
            menuItemId: doc._id.toString(),
            name: doc.name,
            price: unitPrice,
            quantity: qty,
          });
        }

        if (verifiedItems.length === 0) {
          return res.status(400).send({
            error: true,
            message: "No valid menu items found",
          });
        }

        subtotal = parseFloat(subtotal.toFixed(2));
        const { couponCode: appliedCoupon, discount } = await computeDiscount(
          subtotal,
          couponCode,
        );
        const totalPrice = parseFloat(Math.max(0, subtotal - discount).toFixed(2));

        const receivedNum =
          cashReceived !== undefined && cashReceived !== ""
            ? parseFloat(cashReceived)
            : totalPrice;

        if (Number.isNaN(receivedNum) || receivedNum < totalPrice) {
          return res.status(400).send({
            error: true,
            message: `Cash received must be at least ৳${totalPrice.toFixed(2)}`,
          });
        }
        const changeAmount = parseFloat((receivedNum - totalPrice).toFixed(2));

        const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        const randTag = Math.random().toString(36).slice(2, 6).toUpperCase();
        const transactionId = `POS-${dateTag}-${randTag}`;

        const paymentDoc = {
          email: adminEmail,
          customerName: String(customerName).trim(),
          customerPhone: String(customerPhone).trim(),
          orderType: orderType === "takeaway" ? "takeaway" : "dine-in",
          tableNumber:
            orderType === "dine-in" ? String(tableNumber || "").trim() : "",
          notes: String(notes || "").trim(),
          paymentMethod: "cash",
          orderSource: "counter",
          cashReceived: parseFloat(receivedNum.toFixed(2)),
          changeAmount,
          transactionId,
          branchId,
          branchName,
          subtotal,
          discount,
          deliveryFee: 0,
          couponCode: appliedCoupon,
          price: totalPrice,
          date: new Date(),
          status: "pending",
          createdBy: adminEmail,
          menuItemId: verifiedItems.map((i) => i.menuItemId),
          items: verifiedItems,
        };

        const result = await paymentCollection.insertOne(paymentDoc);
        res.send({
          ...result,
          transactionId,
          order: { ...paymentDoc, _id: result.insertedId },
        });
      } catch (error) {
        console.error("POST /orders/cash error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to create counter order" });
      }
    });

    // Branch Admin Orders Management routes (branch-scoped)
    app.get("/orders", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const branch = await resolveAdminBranch(req.decoded.email);
        const bid = branch?._id?.toString();
        const query = branch?.isDefault
          ? { $or: [{ branchId: bid }, { branchId: { $exists: false } }, { branchId: null }] }
          : { branchId: bid };
        const result = await paymentCollection
          .find(query)
          .sort({ date: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /orders error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch orders" });
      }
    });

    app.patch("/orders/:id", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid order ID" });
        }
        const status = req.body?.status;
        if (
          !["pending", "preparing", "ready", "delivered", "failed"].includes(
            status,
          )
        ) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid order status" });
        }
        const orderDoc = await paymentCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!orderDoc) {
          return res.status(404).send({ error: true, message: "Order not found" });
        }
        if (
          orderDoc.status === "delivered" ||
          orderDoc.status === "failed"
        ) {
          return res.status(400).send({
            error: true,
            message: `${orderDoc.status} order status cannot be changed`,
          });
        }
        const result = await paymentCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } },
        );
        if (orderDoc.orderSource !== "counter") {
          await createNotification({
            recipient: orderDoc.email,
            title: `Order ${status.charAt(0).toUpperCase() + status.slice(1)}`,
            message: `Your order (${orderDoc.transactionId}) status updated to ${status}.`,
            type:
              status === "delivered"
                ? "success"
                : status === "failed"
                ? "warning"
                : "order",
            link: `/dashboard/payment-history/${orderDoc._id}`,
          });
        }
        res.send(result);
      } catch (error) {
        console.error("PATCH /orders/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to update order status" });
      }
    });

    // Branch Admin: transfer an active order to another approved branch
    app.patch("/orders/:id/transfer", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        const { targetBranchId } = req.body || {};
        if (!isValidObjectId(id) || !isValidObjectId(targetBranchId)) {
          return res
            .status(400)
            .send({ error: true, message: "Valid order ID and target branch ID are required" });
        }

        const orderDoc = await paymentCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!orderDoc) {
          return res.status(404).send({ error: true, message: "Order not found" });
        }
        if (orderDoc.status === "delivered" || orderDoc.status === "failed") {
          return res.status(400).send({
            error: true,
            message: "Closed orders cannot be transferred",
          });
        }

        const targetBranch = await branchCollection.findOne({
          _id: new ObjectId(targetBranchId),
          status: "approved",
        });
        if (!targetBranch) {
          return res
            .status(404)
            .send({ error: true, message: "Target branch not found or not approved" });
        }

        const newBranchId = targetBranch._id.toString();
        const newBranchName = targetBranch.name;

        const result = await paymentCollection.updateOne(
          { _id: new ObjectId(id) },
          {
            $set: {
              branchId: newBranchId,
              branchName: newBranchName,
              transferredAt: new Date(),
              transferredBy: req.decoded.email.toLowerCase(),
            },
          },
        );

        const transferNotifications = [
          createNotification({
            targetRole: "admin",
            targetBranchId: newBranchId,
            title: "Incoming Transferred Order",
            message: `Order (${orderDoc.transactionId}) worth ৳${parseFloat(orderDoc.price || 0).toFixed(2)} was transferred to ${targetBranch.location || newBranchName}.`,
            type: "order",
            link: "/dashboard/manage-orders",
          }),
        ];
        if (orderDoc.orderSource !== "counter") {
          transferNotifications.push(
            createNotification({
              recipient: orderDoc.email,
              title: "Order Branch Updated",
              message: `Your order (${orderDoc.transactionId}) is now being handled by ${newBranchName} (${targetBranch.location}).`,
              type: "info",
              link: `/dashboard/payment-history/${orderDoc._id}`,
            }),
          );
        }
        await Promise.all(transferNotifications);

        res.send({
          ...result,
          branchId: newBranchId,
          branchName: newBranchName,
          location: targetBranch.location,
        });
      } catch (error) {
        console.error("PATCH /orders/:id/transfer error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to transfer order" });
      }
    });

    // User routes
    app.post("/users", async (req, res) => {
      try {
        const name = req.body?.name ? String(req.body.name).trim() : "";
        const email = req.body?.email?.trim().toLowerCase();
        if (!isValidEmail(email)) {
          return res
            .status(400)
            .send({ error: true, message: "Valid email is required" });
        }
        const existingUser = await userCollection.findOne({ email });
        if (existingUser) {
          return res.send({ message: "User already exists", insertedId: null });
        }
        // Explicitly whitelist fields so client cannot escalate role
        const newUser = {
          name,
          email,
          role: "user",
          createdAt: new Date(),
        };
        const result = await userCollection.insertOne(newUser);
        res.send(result);
      } catch (error) {
        console.error("POST /users error:", error);
        res.status(500).send({ error: true, message: "Failed to create user" });
      }
    });

    app.get("/users", verifyJWT, verifySuperAdmin, async (req, res) => {
      try {
        const result = await userCollection.find().toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /users error:", error);
        res.status(500).send({ error: true, message: "Failed to fetch users" });
      }
    });

    app.get("/users/admin/:email", verifyJWT, async (req, res) => {
      try {
        const email = req.params.email.trim().toLowerCase();
        if (email !== req.decoded.email.toLowerCase()) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const info = await getUserRoleInfo(email);
        res.send({
          admin: info.isAdmin,
          superAdmin: info.isSuperAdmin,
          role: info.role,
          branchId: info.branchId,
        });
      } catch (error) {
        console.error("GET /users/admin/:email error:", error);
        res.status(500).send({ error: true, message: "Internal Server Error" });
      }
    });

    app.patch("/users/admin/:id", verifyJWT, verifySuperAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid user ID" });
        }
        const targetUser = await userCollection.findOne({ _id: new ObjectId(id) });
        if (!targetUser) {
          return res.status(404).send({ error: true, message: "User not found" });
        }

        const branchId = req.body?.branchId || null;
        let resolvedBranch = null;
        if (branchId && isValidObjectId(branchId)) {
          resolvedBranch = await branchCollection.findOne({
            _id: new ObjectId(branchId),
          });
        }
        if (!resolvedBranch) {
          resolvedBranch = await branchCollection.findOne({ isDefault: true });
        }

        const updateFields = {
          role: "admin",
          ...(resolvedBranch
            ? {
                branchId: resolvedBranch._id.toString(),
                branchName: resolvedBranch.name,
              }
            : {}),
        };

        const result = await userCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updateFields },
        );

        if (resolvedBranch && targetUser.email) {
          await branchCollection.updateOne(
            { _id: resolvedBranch._id },
            { $set: { ownerEmail: targetUser.email.toLowerCase() } },
          );
        }

        res.send({
          ...result,
          branchId: resolvedBranch?._id?.toString() || null,
          branchName: resolvedBranch?.name || null,
        });
      } catch (error) {
        console.error("PATCH /users/admin/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to update user role" });
      }
    });

    app.patch("/users/remove-admin/:id", verifyJWT, verifySuperAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid user ID" });
        }
        const targetUser = await userCollection.findOne({ _id: new ObjectId(id) });
        if (!targetUser) {
          return res.status(404).send({ error: true, message: "User not found" });
        }
        if (targetUser.role === "superadmin") {
          return res
            .status(400)
            .send({ error: true, message: "Cannot remove Main Admin role" });
        }
        const result = await userCollection.updateOne(
          { _id: new ObjectId(id) },
          {
            $set: { role: "user" },
            $unset: { branchId: "", branchName: "" },
          },
        );
        res.send(result);
      } catch (error) {
        console.error("PATCH /users/remove-admin/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to remove admin role" });
      }
    });

    app.delete("/users/:id", verifyJWT, verifySuperAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res.status(400).send({ error: true, message: "Invalid user ID" });
        }
        const targetUser = await userCollection.findOne({ _id: new ObjectId(id) });
        if (!targetUser) {
          return res.status(404).send({ error: true, message: "User not found" });
        }
        if (targetUser.email?.toLowerCase() === req.decoded.email.toLowerCase()) {
          return res
            .status(400)
            .send({ error: true, message: "Admins cannot delete their own account" });
        }
        const result = await userCollection.deleteOne({ _id: new ObjectId(id) });
        res.send(result);
      } catch (error) {
        console.error("DELETE /users/:id error:", error);
        res.status(500).send({ error: true, message: "Failed to delete user" });
      }
    });

    // Payment history routes (protected + ownership verified)
    app.get("/payment-history", verifyJWT, async (req, res) => {
      try {
        const requestedEmail = (req.query.email || req.decoded.email)
          .trim()
          .toLowerCase();
        const isAdmin = await isUserAdmin(req.decoded.email);
        if (requestedEmail !== req.decoded.email.toLowerCase() && !isAdmin) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        const query = { email: requestedEmail };
        const result = await paymentCollection
          .find(query)
          .sort({ date: -1 })
          .toArray();
        res.send(result);
      } catch (error) {
        console.error("GET /payment-history error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch payment history" });
      }
    });

    app.get("/payment-history/:id", verifyJWT, async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
          return res
            .status(400)
            .send({ error: true, message: "Invalid payment ID" });
        }
        const payment = await paymentCollection.findOne({ _id: new ObjectId(id) });
        if (!payment) {
          return res
            .status(404)
            .send({ error: true, message: "Payment record not found" });
        }
        const isAdmin = await isUserAdmin(req.decoded.email);
        if (
          payment.email?.toLowerCase() !== req.decoded.email.toLowerCase() &&
          !isAdmin
        ) {
          return res
            .status(403)
            .send({ error: true, message: "Forbidden access" });
        }
        res.send(payment);
      } catch (error) {
        console.error("GET /payment-history/:id error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch payment details" });
      }
    });

    // Admin & User live stats routes
    app.get("/admin-stats", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const [
          usersCount,
          menuItemsCount,
          ordersCount,
          revenueAgg,
          paymentMethodAgg,
          categoryAgg,
          monthlyAgg,
          topItemsAgg,
        ] = await Promise.all([
          userCollection.estimatedDocumentCount(),
          menuCollection.estimatedDocumentCount(),
          paymentCollection.estimatedDocumentCount(),
          paymentCollection
            .aggregate([
              { $group: { _id: null, totalRevenue: { $sum: "$price" } } },
            ])
            .toArray(),
          paymentCollection
            .aggregate([
              {
                $group: {
                  _id: { $ifNull: ["$paymentMethod", "card"] },
                  total: { $sum: "$price" },
                  count: { $sum: 1 },
                },
              },
            ])
            .toArray(),
          menuCollection
            .aggregate([
              { $group: { _id: "$category", count: { $sum: 1 } } },
              { $sort: { count: -1 } },
            ])
            .toArray(),
          paymentCollection
            .aggregate([
              {
                $addFields: {
                  parsedDate: {
                    $convert: {
                      input: "$date",
                      to: "date",
                      onError: null,
                      onNull: null,
                    },
                  },
                },
              },
              { $match: { parsedDate: { $ne: null } } },
              {
                $group: {
                  _id: {
                    year: { $year: "$parsedDate" },
                    month: { $month: "$parsedDate" },
                  },
                  revenue: { $sum: { $ifNull: ["$price", 0] } },
                  orders: { $sum: 1 },
                },
              },
              { $sort: { "_id.year": 1, "_id.month": 1 } },
              { $limit: 12 },
            ])
            .toArray(),
          paymentCollection
            .aggregate([
              { $unwind: "$items" },
              {
                $group: {
                  _id: "$items.name",
                  quantity: { $sum: "$items.quantity" },
                  revenue: {
                    $sum: { $multiply: ["$items.price", "$items.quantity"] },
                  },
                },
              },
              { $sort: { quantity: -1 } },
              { $limit: 5 },
            ])
            .toArray(),
        ]);

        const monthNames = [
          "Jan", "Feb", "Mar", "Apr", "May", "Jun",
          "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ];

        const revenue = parseFloat(
          (revenueAgg[0]?.totalRevenue || 0).toFixed(2),
        );
        const categoryStats = categoryAgg.map((c) => ({
          category: c._id
            ? c._id.charAt(0).toUpperCase() + c._id.slice(1)
            : "Other",
          sold: c.count,
        }));
        const monthlyRevenue = monthlyAgg.map((m) => ({
          month: `${monthNames[(m._id.month || 1) - 1]} ${m._id.year}`,
          revenue: parseFloat((m.revenue || 0).toFixed(2)),
          orders: m.orders,
        }));
        const topItems = topItemsAgg.map((t) => ({
          name: t._id || "Unknown",
          quantity: t.quantity || 0,
          revenue: parseFloat((t.revenue || 0).toFixed(2)),
        }));

        const cashEntry = paymentMethodAgg.find((m) => m._id === "cash");
        const cardEntry = paymentMethodAgg.find((m) => m._id === "card");
        const cashRevenue = parseFloat((cashEntry?.total || 0).toFixed(2));
        const cardRevenue = parseFloat((cardEntry?.total || 0).toFixed(2));

        res.send({
          revenue,
          cashRevenue,
          cardRevenue,
          users: usersCount,
          menuItems: menuItemsCount,
          orders: ordersCount,
          categoryStats,
          monthlyRevenue,
          topItems,
        });
      } catch (error) {
        console.error("GET /admin-stats error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to load admin statistics" });
      }
    });

    app.get("/user-stats", verifyJWT, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const [orders, cartCount, menuCount, reviewCount, bookingsCount] =
          await Promise.all([
            paymentCollection.find({ email }).toArray(),
            cartCollection.countDocuments({ email }),
            menuCollection.estimatedDocumentCount(),
            reviewCollection.countDocuments({ email }),
            bookingCollection.countDocuments({ email }),
          ]);

        const totalSpent = parseFloat(
          orders
            .reduce((sum, order) => sum + parseFloat(order.price || 0), 0)
            .toFixed(2),
        );

        res.send({
          menuCount,
          cartCount,
          ordersCount: orders.length,
          reviewsCount: reviewCount,
          bookingsCount,
          totalSpent,
        });
      } catch (error) {
        console.error("GET /user-stats error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to load user statistics" });
      }
    });

    // =========================================================
    // Semi-SaaS Multi-Branch & Super Admin Analytics Routes
    // =========================================================
    app.get("/branches", async (req, res) => {
      try {
        const allRequested = req.query.all === "true";
        let query = { status: "approved" };
        if (allRequested && req.headers.authorization?.startsWith("Bearer ")) {
          try {
            const token = req.headers.authorization.split(" ")[1];
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const info = await getUserRoleInfo(decoded.email);
            if (info.isSuperAdmin) {
              query = {};
            }
          } catch {
            // Fall back to approved branches
          }
        }
        const result = await branchCollection
          .find(query)
          .sort({ createdAt: -1 })
          .toArray();
        res.send(result.map(formatBranchWithSubdomain));
      } catch (error) {
        console.error("GET /branches error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch branches" });
      }
    });

    // Public lookup by branch subdomain slug (e.g. gulshan.nawabsbistro.com)
    app.get("/branches/by-slug/:slug", async (req, res) => {
      try {
        const slug = makeBranchSlug(req.params.slug);
        let branch = await branchCollection.findOne({
          slug,
          status: "approved",
        });
        if (!branch) {
          const approved = await branchCollection
            .find({ status: "approved" })
            .toArray();
          branch = approved.find(
            (b) => makeBranchSlug(b.location || b.name) === slug,
          );
        }
        if (!branch) {
          return res
            .status(404)
            .send({ error: true, message: "Branch not found" });
        }
        res.send(formatBranchWithSubdomain(branch));
      } catch (error) {
        console.error("GET /branches/by-slug error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch branch" });
      }
    });

    // Branch Admin: view & update own branch info (cannot alter status/commission)
    app.get("/branches/my-branch", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const roleInfo = await getUserRoleInfo(email);
        let branch = null;
        if (roleInfo.branchId && isValidObjectId(roleInfo.branchId)) {
          branch = await branchCollection.findOne({
            _id: new ObjectId(roleInfo.branchId),
          });
        }
        if (!branch) {
          branch = await branchCollection.findOne({ ownerEmail: email });
        }
        if (!branch) {
          branch = await branchCollection.findOne({ isDefault: true });
        }
        if (!branch) {
          return res
            .status(404)
            .send({ error: true, message: "No branch assigned to this admin" });
        }
        res.send(formatBranchWithSubdomain(branch));
      } catch (error) {
        console.error("GET /branches/my-branch error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to fetch branch info" });
      }
    });

    app.patch("/branches/my-branch", verifyJWT, verifyAdmin, async (req, res) => {
      try {
        const email = req.decoded.email.toLowerCase();
        const roleInfo = await getUserRoleInfo(email);
        let branch = null;
        if (roleInfo.branchId && isValidObjectId(roleInfo.branchId)) {
          branch = await branchCollection.findOne({
            _id: new ObjectId(roleInfo.branchId),
          });
        }
        if (!branch) {
          branch = await branchCollection.findOne({ ownerEmail: email });
        }
        if (!branch) {
          branch = await branchCollection.findOne({ isDefault: true });
        }
        if (!branch) {
          return res
            .status(404)
            .send({ error: true, message: "No branch assigned to this admin" });
        }

        const { name, location, address, phone } = req.body || {};
        if (!name || !location) {
          return res.status(400).send({
            error: true,
            message: "Branch name and location are required",
          });
        }

        const updateDoc = {
          $set: {
            name: String(name).trim(),
            location: String(location).trim(),
            address: address ? String(address).trim() : "",
            phone: phone ? String(phone).trim() : "",
            updatedAt: new Date(),
          },
        };

        const result = await branchCollection.updateOne(
          { _id: branch._id },
          updateDoc,
        );
        res.send(result);
      } catch (error) {
        console.error("PATCH /branches/my-branch error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to update branch info" });
      }
    });

    app.patch(
      "/branches/my-branch/open-status",
      verifyJWT,
      verifyAdmin,
      async (req, res) => {
        try {
          const branch = await resolveAdminBranch(req.decoded.email);
          if (!branch) {
            return res
              .status(404)
              .send({ error: true, message: "No branch assigned to this admin" });
          }
          const isOpen = Boolean(req.body?.isOpen);
          const result = await branchCollection.updateOne(
            { _id: branch._id },
            { $set: { isOpen, updatedAt: new Date() } },
          );
          res.send({ ...result, isOpen, branchName: branch.name });
        } catch (error) {
          console.error("PATCH /branches/my-branch/open-status error:", error);
          res
            .status(500)
            .send({ error: true, message: "Failed to update open status" });
        }
      },
    );

    app.post("/branches", verifyJWT, verifySuperAdmin, async (req, res) => {
      try {
        const { name, location, address, phone, ownerEmail, commissionRate } =
          req.body || {};
        if (!name || !location || !isValidEmail(ownerEmail)) {
          return res.status(400).send({
            error: true,
            message: "Branch name, location, and valid owner email are required",
          });
        }
        const normalizedOwner = ownerEmail.trim().toLowerCase();
        const rate = Math.max(0, Math.min(50, parseFloat(commissionRate) || 10));

        // Generate unique subdomain slug
        const baseSlug = makeBranchSlug(req.body?.slug || location || name);
        let slug = baseSlug;
        let counter = 2;
        while (await branchCollection.findOne({ slug })) {
          slug = `${baseSlug}-${counter}`;
          counter += 1;
        }

        const doc = {
          name: String(name).trim(),
          location: String(location).trim(),
          slug,
          address: address ? String(address).trim() : "",
          phone: phone ? String(phone).trim() : "",
          ownerEmail: normalizedOwner,
          commissionRate: rate,
          status: "approved",
          isDefault: false,
          createdAt: new Date(),
        };
        const result = await branchCollection.insertOne(doc);
        const formatted = formatBranchWithSubdomain({
          ...doc,
          _id: result.insertedId,
        });

        // Assign owner as branch admin
        await userCollection.updateOne(
          { email: normalizedOwner },
          {
            $set: {
              role: "admin",
              branchId: result.insertedId.toString(),
            },
          },
        );

        res.send({ ...result, branch: formatted });
      } catch (error) {
        console.error("POST /branches error:", error);
        res
          .status(500)
          .send({ error: true, message: "Failed to create branch" });
      }
    });

    app.patch(
      "/branches/:id/status",
      verifyJWT,
      verifySuperAdmin,
      async (req, res) => {
        try {
          const id = req.params.id;
          if (!isValidObjectId(id)) {
            return res
              .status(400)
              .send({ error: true, message: "Invalid branch ID" });
          }
          const status = req.body?.status;
          if (!["approved", "suspended", "pending"].includes(status)) {
            return res
              .status(400)
              .send({ error: true, message: "Invalid branch status" });
          }
          const branch = await branchCollection.findOne({
            _id: new ObjectId(id),
          });
          if (!branch) {
            return res
              .status(404)
              .send({ error: true, message: "Branch not found" });
          }
          const result = await branchCollection.updateOne(
            { _id: new ObjectId(id) },
            { $set: { status } },
          );

          if (status === "approved" && branch.ownerEmail) {
            await userCollection.updateOne(
              { email: branch.ownerEmail.toLowerCase() },
              {
                $set: {
                  role: "admin",
                  branchId: branch._id.toString(),
                },
              },
            );
          }

          res.send(result);
        } catch (error) {
          console.error("PATCH /branches/:id/status error:", error);
          res
            .status(500)
            .send({ error: true, message: "Failed to update branch status" });
        }
      },
    );

    app.delete(
      "/branches/:id",
      verifyJWT,
      verifySuperAdmin,
      async (req, res) => {
        try {
          const id = req.params.id;
          if (!isValidObjectId(id)) {
            return res
              .status(400)
              .send({ error: true, message: "Invalid branch ID" });
          }
          const branch = await branchCollection.findOne({
            _id: new ObjectId(id),
          });
          if (!branch) {
            return res
              .status(404)
              .send({ error: true, message: "Branch not found" });
          }
          if (branch.isDefault) {
            return res.status(400).send({
              error: true,
              message: "Default main branch cannot be deleted",
            });
          }
          const result = await branchCollection.deleteOne({
            _id: new ObjectId(id),
          });
          res.send(result);
        } catch (error) {
          console.error("DELETE /branches/:id error:", error);
          res
            .status(500)
            .send({ error: true, message: "Failed to delete branch" });
        }
      },
    );

    // Super Admin: Per-branch sales & revenue accounting (read-only metrics)
    app.get(
      "/super-admin/analytics",
      verifyJWT,
      verifySuperAdmin,
      async (req, res) => {
        try {
          const [branches, payments, bookings, menuCount] = await Promise.all([
            branchCollection.find().sort({ createdAt: -1 }).toArray(),
            paymentCollection.find().toArray(),
            bookingCollection.find().toArray(),
            menuCollection.estimatedDocumentCount(),
          ]);

          const defaultId = defaultMainBranch?._id?.toString() || null;

          const branchStatsMap = new Map();
          for (const b of branches) {
            const bid = b._id.toString();
            branchStatsMap.set(bid, {
              _id: bid,
              name: b.name,
              location: b.location,
              ownerEmail: b.ownerEmail,
              status: b.status,
              commissionRate: parseFloat(b.commissionRate ?? 10),
              ordersCount: 0,
              deliveredCount: 0,
              failedCount: 0,
              bookingsCount: 0,
              grossRevenue: 0,
              platformCommission: 0,
              netPayout: 0,
            });
          }

          for (const p of payments) {
            const bid = p.branchId || defaultId;
            if (!bid || !branchStatsMap.has(bid)) continue;
            const entry = branchStatsMap.get(bid);
            const amt = parseFloat(p.price || 0);
            entry.ordersCount += 1;
            if (p.status === "delivered") entry.deliveredCount += 1;
            if (p.status === "failed") entry.failedCount += 1;
            if (p.status !== "failed") {
              entry.grossRevenue += amt;
            }
          }

          for (const bk of bookings) {
            const bid = bk.branchId || defaultId;
            if (bid && branchStatsMap.has(bid)) {
              branchStatsMap.get(bid).bookingsCount += 1;
            }
          }

          let totalRevenue = 0;
          let totalCommission = 0;
          let totalOrders = 0;

          const branchReports = Array.from(branchStatsMap.values()).map((b) => {
            const gross = parseFloat(b.grossRevenue.toFixed(2));
            const commission = parseFloat(
              ((gross * b.commissionRate) / 100).toFixed(2),
            );
            const net = parseFloat((gross - commission).toFixed(2));
            totalRevenue += gross;
            totalCommission += commission;
            totalOrders += b.ordersCount;
            return {
              ...b,
              grossRevenue: gross,
              platformCommission: commission,
              netPayout: net,
            };
          });

          res.send({
            summary: {
              totalRevenue: parseFloat(totalRevenue.toFixed(2)),
              totalCommission: parseFloat(totalCommission.toFixed(2)),
              totalOrders,
              totalMenuItems: menuCount,
              totalBranches: branches.length,
              approvedBranches: branches.filter((b) => b.status === "approved")
                .length,
              pendingBranches: branches.filter((b) => b.status === "pending")
                .length,
            },
            branches: branchReports,
          });
        } catch (error) {
          console.error("GET /super-admin/analytics error:", error);
          res.status(500).send({
            error: true,
            message: "Failed to load super admin analytics",
          });
        }
      },
    );

    // Connect the client to the server (optional starting in v4.7)
    await client.connect();
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!",
    );
  } finally {
    // Keep client open while server runs
  }
}
app.get("/", (req, res) => {
  res.send("Hello from Nawab's Bistro Server......");
});

// Local development: connect immediately & start HTTP server
// Vercel Serverless: exports Express app directly
if (!process.env.VERCEL) {
  ensureInitialized().catch(console.dir);
  app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
}

module.exports = app;
