# Lorry Details API (Developer 03)

Service: `authentication_service` (identity service, port 4001, behind Nginx on 8080)
Base URL: http://localhost:8080 (through Nginx) or http://localhost:4001 (direct)
All endpoints need a **driver** login token:

```
Authorization: Bearer <token from POST /api/auth/login>
```

> The paths follow the existing convention of this service (`/api/vehicles/...`),
> not the `/api/v1/vehicles/...` suggested in the task sheet.

---

## 1. List my vehicles (optionally only lorries)

`GET /api/vehicles/me`
`GET /api/vehicles/me?type=lorry`

`type` is optional: `car`, `van`, `suv`, `other` or `lorry` (any case).
Without `type` the endpoint behaves exactly as before.

**200**
```json
{
  "count": 1,
  "vehicles": [
    {
      "id": "6750...a1",
      "driverId": "6750...d1",
      "vehicleType": "lorry",
      "plateNumber": "LB-4521",
      "brand": "Tata",
      "model": "LPT 1109",
      "year": 2019,
      "crNumber": null,
      "vehicleDescription": "",
      "revenueLicenceExpiry": null,
      "insuranceExpiry": null,
      "lorry": {
        "bodyType": "box",
        "maxPayloadKg": 5000,
        "cargoLengthCm": 480,
        "cargoWidthCm": 200,
        "cargoHeightCm": 210,
        "cargoVolumeM3": 20.16,
        "hasCover": true,
        "hasRefrigeration": false
      },
      "photos": [{ "url": "https://res.cloudinary.com/...", "isPrimary": true }],
      "verificationStatus": "pending",
      "createdAt": "2026-12-06T10:00:00.000Z",
      "updatedAt": "2026-12-06T10:00:00.000Z"
    }
  ]
}
```
The list does **not** include `documents`; open one vehicle for that.

| Status | When |
|---|---|
| 400 | `type` is not a known vehicle type |
| 401 | no token / invalid token |
| 403 | logged in, but not a driver |
| 404 | user has no driver profile |

---

## 2. One vehicle (full lorry details)

`GET /api/vehicles/:id`

**200** – same lorry object as above, plus `documents`:
```json
{
  "message": "Vehicle retrieved successfully",
  "vehicle": {
    "id": "6750...a1",
    "...": "all fields from section 1",
    "documents": [
      {
        "type": "crBook",
        "label": "Registration certificate (CR book)",
        "mimeType": "application/pdf",
        "format": "pdf",
        "uploadedAt": "2026-12-06T10:00:00.000Z"
      }
    ]
  }
}
```
For a car/van/SUV the vehicle is returned in its existing shape (`_id`, `passengerSeats`, ...), without `documents`.

| Status | When |
|---|---|
| 400 | `id` is not a valid ID |
| 401 / 403 | as above |
| 404 | vehicle does not exist **or belongs to another driver** (same answer on purpose) |

`registration date` = `createdAt`. `driverId` is the Driver profile ID (same as every other vehicle).

---

## 3. Link to a private document

`GET /api/vehicles/:id/documents/:documentType`

`documentType`: `crBook`, `revenueLicence` or `insuranceCertificate`

**200** (header `Cache-Control: no-store`)
```json
{
  "documentType": "crBook",
  "label": "Registration certificate (CR book)",
  "mimeType": "application/pdf",
  "url": "https://api.cloudinary.com/v1_1/.../download?...",
  "expiresAt": "2026-12-06T10:10:00.000Z"
}
```
The link works for **10 minutes**. The app should call this only when the driver taps
"View" and should not store the link.

| Status | When |
|---|---|
| 400 | unknown `documentType`, or invalid `id` |
| 401 / 403 | as above |
| 404 | vehicle not found / not yours, a car, or that document is missing |

---

## Files

| File | Change |
|---|---|
| `controllers/vehicleDetailsController.js` | **new** – single vehicle + document link |
| `utils/vehicleDetails.js` | **new** – type filter and response helpers |
| `controllers/vehicleController.js` | `getMyVehicles` gained the optional `?type=` filter |
| `routes/vehicleRoute.js` | two new GET routes (below `/me`) |
| `tests/vehicleDetails.test.js` | **new** – unit tests (`npm test`) |
| `postman/Lorry-Details.postman_collection.json` | **new** – Postman tests |
| `docs/lorry-details-api.md` | **new** – this document |

No database migration is needed: Developer 02 already added the lorry fields and indexes.
