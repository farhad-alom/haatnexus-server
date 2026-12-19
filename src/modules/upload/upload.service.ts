// ImgBB API থেকে ইমেজ আপলোড করা হবে
export async function uploadImageToImgBB(base64Image: string): Promise<string> {
  const apiKey = process.env.IMGBB_API_KEY;

  // API key না থাকলে পরিষ্কার এরর
  if (!apiKey) {
    throw new Error("IMGBB_API_KEY is missing");
  }

  // ImgBB form data তৈরি
  const formData = new URLSearchParams();
  formData.append("key", apiKey);
  formData.append("image", base64Image);

  // ImgBB API call
  const response = await fetch("https://api.imgbb.com/1/upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formData.toString(),
  });

  const result = (await response.json()) as {
    success?: boolean;
    data?: { url?: string; display_url?: string };
  };

  // আপলোড ব্যর্থ হলে এরর
  if (!response.ok || !result.success) {
    throw new Error("Image upload failed");
  }

  const imageUrl = result.data?.display_url || result.data?.url;

  // URL না পেলে এরর
  if (!imageUrl) {
    throw new Error("Image URL not found");
  }

  return imageUrl;
}
