export type Client = {
  id: string;
  name: string;
  phone: string;
  businessName: string | null;
  email: string | null;
  gstin: string | null;
  billingAddress: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ClientFormData = {
  name: string;
  phone: string;
  businessName: string;
  email: string;
  gstin: string;
  billingAddress: string;
};
