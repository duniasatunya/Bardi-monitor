package id.bardi.tv;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.View;

/** Kursor tanda panah kecil yang digerakkan tombol arah remote. */
public class Kursor extends View {
    public float x = 400, y = 300;
    private final Paint isi = new Paint(Paint.ANTI_ALIAS_FLAG), garis = new Paint(Paint.ANTI_ALIAS_FLAG);
    public Kursor(Context c) {
        super(c);
        isi.setColor(0xFFFFFFFF); garis.setColor(0xFF000000); garis.setStyle(Paint.Style.STROKE); garis.setStrokeWidth(3);
        setFocusable(false); setClickable(false);
    }
    @Override protected void onDraw(Canvas c) {
        android.graphics.Path p = new android.graphics.Path();
        p.moveTo(x, y); p.lineTo(x, y + 34); p.lineTo(x + 9, y + 26); p.lineTo(x + 16, y + 40); p.lineTo(x + 22, y + 37);
        p.lineTo(x + 15, y + 24); p.lineTo(x + 26, y + 24); p.close();
        c.drawPath(p, isi); c.drawPath(p, garis);
    }
}
