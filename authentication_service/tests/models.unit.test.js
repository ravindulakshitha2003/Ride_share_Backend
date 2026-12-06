// =============================================================================
// Unit tests for the data rules in the User, Driver and Vehicle models.
// validateSync() checks the schema rules WITHOUT connecting to MongoDB.
// Run:  npm test
// =============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import User from '../models/User.js';
import Driver from '../models/Driver.js';
import Vehicle from '../models/Vehicle.js';

// ---------- valid sample data that each test changes one field of ----------
const validUser = () => ({
  name: 'Nimal Perera',
  mobile: '+94771234567',
  email: 'NIMAL@Example.com',
  passwordHash: 'hashed-password',
  role: 'passenger',
  gender: 'male',
  dateOfBirth: new Date('2000-01-15'),
  profilePhotoUrl: 'https://res.cloudinary.com/demo/profile.jpg',
  profilePhotoPublicId: 'share-ride/profiles/abc',
});

const validDriver = () => ({
  driverId: new mongoose.Types.ObjectId(),
  nicNumber: '200012345678',
  drivingLicenceNumber: 'B1234567',
  licenceClass: ['B1', 'B'],
  licenceExpiryDate: new Date('2030-05-01'),
  address: '12 Galle Road, Colombo',
  emergencyContactName: 'Kamala Perera',
  emergencyContactPhone: '+94711111111',
});

const validVehicle = () => ({
  driver: new mongoose.Types.ObjectId(),
  vehicleType: 'car',
  brand: 'Toyota',
  model: 'Axio',
  year: 2018,
  color: 'White',
  plateNumber: 'CAB-1234',
  passengerSeats: 4,
  airConditioning: true,
  luggageSpace: 'available',
  crNumber: 'CR-5566',
  revenueLicenceExpiry: new Date('2027-01-01'),
  insuranceExpiry: new Date('2027-01-01'),
  vehiclePhotoUrl: 'https://res.cloudinary.com/demo/car.jpg',
  vehiclePhotoPublicId: 'share-ride/vehicle-photos/xyz',
});

// Returns the list of fields that failed validation (empty list = valid).
function errorFields(doc) {
  const err = doc.validateSync();
  return err ? Object.keys(err.errors) : [];
}

// ----------------------------------------------------------------------------
// User
// ----------------------------------------------------------------------------

test('User: valid user passes and email is stored in lower case', () => {
  const user = new User(validUser());
  assert.deepEqual(errorFields(user), []);
  assert.equal(user.email, 'nimal@example.com');
});

test('User: name, mobile and email are required', () => {
  const data = validUser();
  delete data.name; delete data.mobile; delete data.email;
  const fields = errorFields(new User(data));
  assert.ok(fields.includes('name'));
  assert.ok(fields.includes('mobile'));
  assert.ok(fields.includes('email'));
});

test('User: password is required for email accounts but not for Google accounts', () => {
  const emailUser = validUser();
  delete emailUser.passwordHash;
  assert.ok(errorFields(new User(emailUser)).includes('passwordHash'));

  const googleUser = { ...validUser(), googleId: 'google-123', authProvider: 'google' };
  delete googleUser.passwordHash;
  delete googleUser.profilePhotoPublicId;
  assert.deepEqual(errorFields(new User(googleUser)), []);
});

test('User: gender and role only accept the allowed values', () => {
  assert.ok(errorFields(new User({ ...validUser(), gender: 'unknown' })).includes('gender'));
  assert.ok(errorFields(new User({ ...validUser(), role: 'admin' })).includes('role'));
  assert.deepEqual(errorFields(new User({ ...validUser(), gender: 'prefer_not_to_say' })), []);
});

test('User: date of birth cannot be in the future', () => {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
  assert.ok(errorFields(new User({ ...validUser(), dateOfBirth: future })).includes('dateOfBirth'));
});

// ----------------------------------------------------------------------------
// Driver profile
// ----------------------------------------------------------------------------

test('Driver: valid profile passes and starts as "pending" verification', () => {
  const driver = new Driver(validDriver());
  assert.deepEqual(errorFields(driver), []);
  assert.equal(driver.verificationStatus, 'pending');
});

test('Driver: NIC and licence number are required', () => {
  const data = validDriver();
  delete data.nicNumber; delete data.drivingLicenceNumber;
  const fields = errorFields(new Driver(data));
  assert.ok(fields.includes('nicNumber'));
  assert.ok(fields.includes('drivingLicenceNumber'));
});

test('Driver: at least one licence class is required', () => {
  assert.ok(errorFields(new Driver({ ...validDriver(), licenceClass: [] })).includes('licenceClass'));
});

test('Driver: verification status only allows pending, verified or rejected', () => {
  assert.ok(errorFields(new Driver({ ...validDriver(), verificationStatus: 'maybe' })).includes('verificationStatus'));
  assert.deepEqual(errorFields(new Driver({ ...validDriver(), verificationStatus: 'verified' })), []);
});

// ----------------------------------------------------------------------------
// Vehicle
// ----------------------------------------------------------------------------

test('Vehicle: valid vehicle passes', () => {
  assert.deepEqual(errorFields(new Vehicle(validVehicle())), []);
});

test('Vehicle: type must be car, van, suv or other', () => {
  assert.ok(errorFields(new Vehicle({ ...validVehicle(), vehicleType: 'bus' })).includes('vehicleType'));
});

test('Vehicle: passenger seats must be at least 1', () => {
  assert.ok(errorFields(new Vehicle({ ...validVehicle(), passengerSeats: 0 })).includes('passengerSeats'));
});

test('Vehicle: year cannot be before 1900 or far in the future', () => {
  assert.ok(errorFields(new Vehicle({ ...validVehicle(), year: 1850 })).includes('year'));
  const tooNew = new Date().getFullYear() + 5;
  assert.ok(errorFields(new Vehicle({ ...validVehicle(), year: tooNew })).includes('year'));
});

test('Vehicle: luggage space only allows available, limited or unavailable', () => {
  assert.ok(errorFields(new Vehicle({ ...validVehicle(), luggageSpace: 'huge' })).includes('luggageSpace'));
});
