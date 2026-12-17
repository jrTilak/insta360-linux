// The kernel ABI depends on the platform's ioctl numbers and struct layouts.
// Keep it in this translation unit and let Rust own the file descriptors.
#include <errno.h>
#include <linux/usb/video.h>
#include <linux/uvcvideo.h>
#include <linux/videodev2.h>
#include <poll.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>

static int call(int fd, unsigned long op, void *arg) {
    int rc;
    do {
        rc = ioctl(fd, op, arg);
    } while (rc == -1 && errno == EINTR);
    return rc == -1 ? -errno : 0;
}

int video_control(int fd, uint32_t id, int32_t out[5]) {
    struct v4l2_queryctrl q = {.id = id};
    struct v4l2_control c = {.id = id};
    int rc = call(fd, VIDIOC_QUERYCTRL, &q);
    if (rc)
        return rc;
    if (q.flags & (V4L2_CTRL_FLAG_DISABLED | V4L2_CTRL_FLAG_READ_ONLY))
        return -ENOTSUP;
    rc = call(fd, VIDIOC_G_CTRL, &c);
    if (rc)
        return rc;
    out[0] = q.minimum;
    out[1] = q.maximum;
    out[2] = q.step;
    out[3] = q.default_value;
    out[4] = c.value;
    return 0;
}

int video_set(int fd, uint32_t id, int32_t value) {
    struct v4l2_control c = {.id = id, .value = value};
    return call(fd, VIDIOC_S_CTRL, &c);
}

int video_xu(int fd, uint8_t unit, uint8_t selector, uint8_t request, uint16_t size,
             uint8_t *data) {
    struct uvc_xu_control_query q = {
        .unit = unit, .selector = selector, .query = request, .size = size, .data = data};
    return call(fd, UVCIOC_CTRL_QUERY, &q);
}

int video_size(int fd, uint32_t index, uint32_t out[2]) {
    struct v4l2_frmsizeenum s = {.index = index, .pixel_format = V4L2_PIX_FMT_MJPEG};
    int rc = call(fd, VIDIOC_ENUM_FRAMESIZES, &s);
    if (rc)
        return rc;
    if (s.type != V4L2_FRMSIZE_TYPE_DISCRETE)
        return -ENOTSUP;
    out[0] = s.discrete.width;
    out[1] = s.discrete.height;
    return 0;
}

int video_fps(int fd, uint32_t index, uint32_t width, uint32_t height) {
    struct v4l2_frmivalenum f = {
        .index = index, .pixel_format = V4L2_PIX_FMT_MJPEG, .width = width, .height = height};
    int rc = call(fd, VIDIOC_ENUM_FRAMEINTERVALS, &f);
    if (rc)
        return rc;
    if (f.type != V4L2_FRMIVAL_TYPE_DISCRETE || !f.discrete.numerator)
        return -ENOTSUP;
    return (int)((double)f.discrete.denominator / f.discrete.numerator + 0.5);
}

#define BUFFERS 3
struct stream {
    int fd;
    struct {
        void *addr;
        size_t length;
    } map[BUFFERS];
    int active;
};

void video_stop(struct stream *s) {
    enum v4l2_buf_type type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
    if (s->active)
        call(s->fd, VIDIOC_STREAMOFF, &type);
    for (int i = 0; i < BUFFERS; i++) {
        if (s->map[i].length)
            munmap(s->map[i].addr, s->map[i].length);
    }
    free(s);
}

int video_start(int fd, uint32_t width, uint32_t height, uint32_t fps, struct stream **out) {
    enum v4l2_buf_type type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
    struct v4l2_format format = {.type = type};
    format.fmt.pix.width = width;
    format.fmt.pix.height = height;
    format.fmt.pix.pixelformat = V4L2_PIX_FMT_MJPEG;
    format.fmt.pix.field = V4L2_FIELD_ANY;
    int rc = call(fd, VIDIOC_S_FMT, &format);
    if (rc)
        return rc;
    if (format.fmt.pix.pixelformat != V4L2_PIX_FMT_MJPEG || format.fmt.pix.width != width ||
        format.fmt.pix.height != height)
        return -ENOTSUP;

    struct v4l2_streamparm params = {.type = type};
    params.parm.capture.timeperframe = (struct v4l2_fract){1, fps};
    rc = call(fd, VIDIOC_S_PARM, &params);
    if (rc)
        return rc;
    struct v4l2_requestbuffers req = {.count = BUFFERS, .type = type, .memory = V4L2_MEMORY_MMAP};
    rc = call(fd, VIDIOC_REQBUFS, &req);
    if (rc)
        return rc;
    if (!req.count || req.count > BUFFERS)
        return -ENOMEM;
    struct stream *s = calloc(1, sizeof(*s));
    if (!s)
        return -ENOMEM;
    s->fd = fd;
    for (unsigned i = 0; i < req.count; i++) {
        struct v4l2_buffer b = {.type = type, .memory = V4L2_MEMORY_MMAP, .index = i};
        rc = call(fd, VIDIOC_QUERYBUF, &b);
        if (rc)
            goto fail;
        void *addr = mmap(NULL, b.length, PROT_READ | PROT_WRITE, MAP_SHARED, fd, b.m.offset);
        if (addr == MAP_FAILED) {
            rc = -errno;
            goto fail;
        }
        s->map[i].addr = addr;
        s->map[i].length = b.length;
        rc = call(fd, VIDIOC_QBUF, &b);
        if (rc)
            goto fail;
    }
    rc = call(fd, VIDIOC_STREAMON, &type);
    if (rc)
        goto fail;
    s->active = 1;
    *out = s;
    return 0;
fail:
    video_stop(s);
    return rc;
}

// Drain stale frames when the UI falls behind. Never queue work without a reader.
int video_read(struct stream *s, uint8_t *out, size_t capacity) {
    struct pollfd p = {.fd = s->fd, .events = POLLIN};
    int rc = poll(&p, 1, 500);
    if (rc == 0)
        return 0;
    if (rc < 0)
        return -errno;
    int size = 0;
    for (int i = 0; i < BUFFERS; i++) {
        struct v4l2_buffer b = {.type = V4L2_BUF_TYPE_VIDEO_CAPTURE, .memory = V4L2_MEMORY_MMAP};
        rc = call(s->fd, VIDIOC_DQBUF, &b);
        if (rc == -EAGAIN)
            break;
        if (rc)
            return rc;
        if (b.index >= BUFFERS || b.bytesused > s->map[b.index].length || b.bytesused > capacity)
            return -EOVERFLOW;
        if (!(b.flags & V4L2_BUF_FLAG_ERROR) && b.bytesused) {
            memcpy(out, s->map[b.index].addr, b.bytesused);
            size = b.bytesused;
        }
        rc = call(s->fd, VIDIOC_QBUF, &b);
        if (rc)
            return rc;
    }
    return size;
}

int video_menu_item(int fd, uint32_t id, uint32_t index) {
    struct v4l2_querymenu item = {.id = id, .index = index};
    return call(fd, VIDIOC_QUERYMENU, &item);
}
